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
@Injectable()
export class FlagStream implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(FlagStream.name);
  private readonly streams = new Map<string, Set<Response>>();
  private listener?: pg.Client;
  private heartbeat?: NodeJS.Timeout;
  private closed = false;

  constructor(
    private readonly flags: FlagsService,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.listen();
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
    await this.listener?.end().catch(() => undefined);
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
    });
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

  private async listen(): Promise<void> {
    const client = new pg.Client({ connectionString: this.config.databaseUrl });
    client.on('notification', ({ payload }) => {
      if (!payload) return;
      this.push(payload).catch((error) =>
        this.logger.error('Pushing a flag update failed', error),
      );
    });
    client.on('error', (error) => {
      this.logger.warn(`Listener connection lost: ${error.message}`);
      this.reconnect();
    });
    await client.connect();
    await client.query(`LISTEN ${FLAGS_CHANNEL}`);
    this.listener = client;
  }

  private reconnect(): void {
    if (this.closed) return;
    setTimeout(() => {
      if (this.closed) return;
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
