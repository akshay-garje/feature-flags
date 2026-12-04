import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { FlagClient } from './client.ts';

// Node has no EventSource by default, so this exercises the polling path.
describe('FlagClient (polling)', () => {
  let server: http.Server;
  let url: string;
  let snapshot = { version: 1, flags: [] as unknown[] };
  const requests: Array<{ etag?: string; auth?: string }> = [];

  beforeAll(async () => {
    server = http.createServer((request, response) => {
      const etag = `"${snapshot.version}"`;
      requests.push({
        etag: request.headers['if-none-match'],
        auth: request.headers.authorization,
      });
      if (request.headers['if-none-match'] === etag) {
        response.writeHead(304, { etag }).end();
        return;
      }
      response
        .writeHead(200, { 'content-type': 'application/json', etag })
        .end(JSON.stringify(snapshot));
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(() => server.close());

  it('loads flags, sends the ETag back and picks up changes', async () => {
    snapshot = {
      version: 1,
      flags: [{ key: 'banner', enabled: true, rollout: 100, rules: [] }],
    };
    const client = new FlagClient({
      url,
      clientKey: 'client_abc',
      pollIntervalMs: 20,
    });
    let changes = 0;
    client.onChange(() => (changes += 1));

    await client.ready;
    expect(client.isEnabled('banner', { id: 'u1' })).toBe(true);
    expect(client.isEnabled('unknown', { id: 'u1' })).toBe(false);
    expect(client.isEnabled('unknown', { id: 'u1' }, true)).toBe(true);
    expect(requests[0]).toEqual({
      etag: undefined,
      auth: 'Bearer client_abc',
    });

    await vi.waitFor(() => expect(requests.length).toBeGreaterThan(2));
    expect(requests[1].etag).toBe('"1"');
    expect(changes).toBe(1);

    snapshot = {
      version: 2,
      flags: [{ key: 'banner', enabled: false, rollout: 100, rules: [] }],
    };
    await vi.waitFor(() =>
      expect(client.isEnabled('banner', { id: 'u1' })).toBe(false),
    );
    expect(changes).toBe(2);

    client.close();
    const seen = requests.length;
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(requests.length).toBeLessThanOrEqual(seen + 1);
  });
});
