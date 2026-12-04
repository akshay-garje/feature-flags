export interface AppConfig {
  port: number;
  databaseUrl: string;
  corsOrigin?: string;
  trustProxy: boolean;
  signupsPerHour: number; // per IP
  projectTtlDays: number; // 0 = never purge
  maxFlagsPerProject: number;
  maxStreamsPerProject: number;
}

export const CONFIG = Symbol('CONFIG');

type Env = Record<string, string | undefined>;

function int(env: Env, name: string, fallback: number): number {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} must be a non-negative integer, got "${raw}"`);
  }
  return value;
}

export function loadConfig(env: Env = process.env): AppConfig {
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  return {
    port: int(env, 'PORT', 3000),
    databaseUrl: env.DATABASE_URL,
    corsOrigin: env.CORS_ORIGIN || undefined,
    trustProxy: env.TRUST_PROXY === 'true',
    signupsPerHour: int(env, 'SIGNUPS_PER_HOUR', 20),
    projectTtlDays: int(env, 'PROJECT_TTL_DAYS', 0),
    maxFlagsPerProject: int(env, 'MAX_FLAGS_PER_PROJECT', 50),
    maxStreamsPerProject: int(env, 'MAX_STREAMS_PER_PROJECT', 20),
  };
}
