import { evaluate, type FlagConfig, type User } from './evaluate.ts';

export interface ClientOptions {
  url: string; // e.g. https://flags.example.com/api
  clientKey: string;
  pollIntervalMs?: number; // only used where EventSource is missing
}

interface Snapshot {
  version: number;
  flags: FlagConfig[];
}

// Keeps a local copy of the project's flags and evaluates against it, so
// isEnabled() is synchronous and never makes a request.
export class FlagClient {
  readonly ready: Promise<void>;
  private flags = new Map<string, FlagConfig>();
  private version = -1;
  private readonly listeners = new Set<() => void>();
  private source?: EventSource;
  private timer?: ReturnType<typeof setTimeout>;
  private etag?: string;
  private closed = false;
  private markReady!: () => void;

  constructor(private readonly options: ClientOptions) {
    this.ready = new Promise((resolve) => (this.markReady = resolve));
    if (typeof EventSource === 'undefined') void this.poll();
    else this.stream();
  }

  isEnabled(key: string, user: User, fallback = false): boolean {
    const flag = this.flags.get(key);
    return flag ? evaluate(flag, user) : fallback;
  }

  all(): FlagConfig[] {
    return [...this.flags.values()];
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  close(): void {
    this.closed = true;
    this.source?.close();
    clearTimeout(this.timer);
    this.listeners.clear();
  }

  private apply(snapshot: Snapshot): void {
    // the server sends a full snapshot on connect and may repeat one
    if (snapshot.version === this.version) {
      this.markReady();
      return;
    }
    this.version = snapshot.version;
    this.flags = new Map(snapshot.flags.map((flag) => [flag.key, flag]));
    this.markReady();
    for (const listener of this.listeners) listener();
  }

  private stream(): void {
    const { url, clientKey } = this.options;
    // EventSource reconnects by itself, and the server resends everything on connect
    this.source = new EventSource(
      `${url}/sdk/stream?key=${encodeURIComponent(clientKey)}`,
    );
    this.source.addEventListener('flags', (event) => {
      this.apply(JSON.parse((event as MessageEvent<string>).data));
    });
  }

  private async poll(): Promise<void> {
    const { url, clientKey, pollIntervalMs = 10_000 } = this.options;
    try {
      const response = await fetch(`${url}/sdk/flags`, {
        headers: {
          authorization: `Bearer ${clientKey}`,
          ...(this.etag ? { 'if-none-match': this.etag } : {}),
        },
      });
      if (response.status === 200) {
        this.etag = response.headers.get('etag') ?? undefined;
        this.apply(await response.json());
      }
    } catch {
      // keep the last known flags and try again next round
    }
    if (!this.closed)
      this.timer = setTimeout(() => this.poll(), pollIntervalMs);
  }
}
