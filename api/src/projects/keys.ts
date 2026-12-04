import { createHash, randomBytes } from 'node:crypto';

export function newKey(prefix: 'admin' | 'client'): string {
  return `${prefix}_${randomBytes(24).toString('base64url')}`;
}

// admin keys are random 192-bit values, so a plain sha256 is enough (no salt, no slow hash)
export function hashKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}
