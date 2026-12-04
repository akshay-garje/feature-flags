import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module.js';
import { type AppConfig, CONFIG } from '../src/config.js';
import { setup } from '../src/setup.js';

export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  'postgres://postgres:postgres@localhost:5434/flags_test';

export const testConfig: AppConfig = {
  port: 0,
  databaseUrl: TEST_DATABASE_URL,
  trustProxy: false,
  signupsPerHour: 1000,
  projectTtlDays: 0,
  maxFlagsPerProject: 50,
  maxStreamsPerProject: 20,
};

// A real port, because the stream tests need a real connection. Bound to
// 127.0.0.1 explicitly: on '::' (the default) macOS can hand out a port another
// process already holds on 127.0.0.1, and that process then answers our requests.
export async function startApp(
  overrides: Partial<AppConfig> = {},
): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(CONFIG)
    .useValue({ ...testConfig, ...overrides })
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  setup(app);
  await app.listen(0, '127.0.0.1');
  return app;
}

export interface Snapshot {
  version: number;
  flags: Array<{ key: string; enabled: boolean; rollout: number }>;
}

export async function openStream(app: NestExpressApplication, key: string) {
  const abort = new AbortController();
  const response = await fetch(
    `${await app.getUrl()}/api/sdk/stream?key=${key}`,
    { signal: abort.signal },
  );
  const reader = response
    .body!.pipeThrough(new TextDecoderStream())
    .getReader();
  let buffer = '';

  // resolves with the next "flags" event, skipping heartbeats
  async function next(): Promise<Snapshot> {
    for (;;) {
      const end = buffer.indexOf('\n\n');
      if (end === -1) {
        const { value, done } = await reader.read();
        if (done) throw new Error('stream closed');
        buffer += value;
        continue;
      }
      const frame = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const data = frame.split('\n').find((line) => line.startsWith('data: '));
      if (data) return JSON.parse(data.slice(6));
    }
  }

  return { status: response.status, next, close: () => abort.abort() };
}
