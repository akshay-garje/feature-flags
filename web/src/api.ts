import type { Rule } from '@flags/sdk';

export const API_URL: string = import.meta.env.VITE_API_URL ?? '/api';

export interface Flag {
  key: string;
  name: string;
  description: string;
  enabled: boolean;
  rollout: number;
  rules: Rule[];
  version: number;
}

export type FlagPatch = Partial<Omit<Flag, 'key' | 'version'>>;

export interface Change {
  id: string;
  action: 'created' | 'updated' | 'deleted';
  before: FlagPatch | null;
  after: FlagPatch | null;
  createdAt: string;
}

export interface Sandbox {
  adminKey: string;
  clientKey: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: any,
  ) {
    super(body?.message?.toString() ?? `Request failed (${status})`);
  }
}

async function call<T>(
  method: string,
  path: string,
  adminKey?: string,
  body?: unknown,
): Promise<T> {
  const response = await fetch(API_URL + path, {
    method,
    headers: {
      ...(adminKey ? { authorization: `Bearer ${adminKey}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  const data = text ? JSON.parse(text) : undefined;
  if (!response.ok) throw new ApiError(response.status, data);
  return data;
}

export const api = {
  createSandbox: () =>
    call<Sandbox>('POST', '/projects', undefined, { withSampleFlags: true }),
  flags: (key: string) => call<Flag[]>('GET', '/flags', key),
  create: (key: string, flag: { key: string; name: string }) =>
    call<Flag>('POST', '/flags', key, flag),
  update: (key: string, flagKey: string, patch: FlagPatch, version: number) =>
    call<Flag>('PATCH', `/flags/${flagKey}`, key, { ...patch, version }),
  remove: (key: string, flagKey: string) =>
    call<void>('DELETE', `/flags/${flagKey}`, key),
  history: (key: string, flagKey: string) =>
    call<Change[]>('GET', `/flags/${flagKey}/history`, key),
};
