import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import type { Response } from 'express';
import pg from 'pg';
import { type AppConfig, CONFIG } from '../config.js';
import { FLAGS_CHANNEL, FlagsService } from '../flags/flags.service.js';

const HEARTBEAT_MS = 25_000;
const RECONNECT_MS = 1000;

// Open SSE responses per project, fed by Postgres LISTEN/NOTIFY. A change
// made through any instance reaches the streams held by every instance.
//
// The LISTEN connection is only held while this instance has streams open.
// A permanently open connection would keep a scale-to-zero database awake.
@Injectable()
export class FlagStream implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(FlagStream.name);
  private readonly streams = new Map<string, Set<Response>>();
  private listener?: Promise<pg.Client>;
  private heartbeat?: NodeJS.Timeout;
  private closed = false;

  constructor(
    private readonly flags: FlagsService,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {}

  onApplicationBootstrap(): void {
    // comment lines keep proxies from closing an idle connection
    this.heartbeat = setInterval(() => {
      for (const set of this.streams.values()) {
        for (const response of set) response.write(': ping\n\n');
      }
    }, HEARTBEAT_MS);
  }

  async onModuleDestroy(): Promise<void> {
    this.closed = true;
    clearInterval(this.heartbeat);
    // open streams would keep the HTTP server from closing
    for (const set of this.streams.values()) {
      for (const response of set) response.end();
    }
    this.streams.clear();
    await this.stopListening();
  }

  hasRoom(projectId: string): boolean {
    return (
      (this.streams.get(projectId)?.size ?? 0) <
      this.config.maxStreamsPerProject
    );
  }

  async open(projectId: string, response: Response): Promise<void> {
    let set = this.streams.get(projectId);
    if (!set) this.streams.set(projectId, (set = new Set()));
    // register before reading the snapshot: a change in between is sent twice rather than lost
    set.add(response);
    response.on('close', () => {
      set.delete(response);
      if (set.size === 0 && this.streams.get(projectId) === set) {
        this.streams.delete(projectId);
      }
      if (this.streams.size === 0) void this.stopListening();
    });
    await this.listen();
    response.write(this.frame(await this.flags.snapshot(projectId)));
  }

  private frame(snapshot: unknown): string {
    return `event: flags\ndata: ${JSON.stringify(snapshot)}\n\n`;
  }

  private async push(projectId: string): Promise<void> {
    const set = this.streams.get(projectId);
    if (!set?.size) return;
    const frame = this.frame(await this.flags.snapshot(projectId));
    for (const response of set) response.write(frame);
  }

  private listen(): Promise<pg.Client> {
    if (!this.listener) {
      const ready = this.connect();
      this.listener = ready;
      ready.catch(() => {
        if (this.listener === ready) this.listener = undefined;
      });
    }
    return this.listener;
  }

  private connect(): Promise<pg.Client> {
    const client = new pg.Client({ connectionString: this.config.databaseUrl });
    const ready = (async () => {
      await client.connect();
      await client.query(`LISTEN ${FLAGS_CHANNEL}`);
      return client;
    })();
    client.on('notification', ({ payload }) => {
      if (!payload) return;
      this.push(payload).catch((error) =>
        this.logger.error('Pushing a flag update failed', error),
      );
    });
    // 'end' as well as 'error': a database that scales to zero just closes the connection
    const lost = (reason: string) => {
      if (this.listener !== ready) return; // stopped on purpose
      this.listener = undefined;
      this.logger.warn(`Listener connection lost: ${reason}`);
      client.end().catch(() => undefined);
      this.reconnect();
    };
    client.on('error', (error) => lost(error.message));
    client.on('end', () => lost('closed by the server'));
    return ready;
  }

  private async stopListening(): Promise<void> {
    const listener = this.listener;
    this.listener = undefined;
    const client = await listener?.catch(() => undefined);
    await client?.end().catch(() => undefined);
  }

  private reconnect(): void {
    setTimeout(() => {
      if (this.closed || this.streams.size === 0) return;
      this.listen()
        .then(() => {
          // notifications sent while we were away are gone, so refresh everyone
          for (const projectId of this.streams.keys()) {
            this.push(projectId).catch(() => undefined);
          }
        })
        .catch(() => this.reconnect());
    }, RECONNECT_MS);
  }
}
