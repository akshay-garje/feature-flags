export interface Rule {
  attribute: string;
  op: 'in' | 'not_in';
  values: string[];
}

export interface FlagConfig {
  key: string;
  enabled: boolean;
  rollout: number; // 0-100
  rules: Rule[];
}

export interface User {
  id: string;
  [attribute: string]: string | number | boolean | undefined;
}

const encoder = new TextEncoder();

// MurmurHash3, 32-bit. Small, fast and spreads similar ids (user-1, user-2, ...) evenly.
export function murmur3(input: string, seed = 0): number {
  const data = encoder.encode(input);
  const blocks = data.length >> 2;
  let h = seed;

  for (let i = 0; i < blocks; i += 1) {
    let k =
      data[i * 4] |
      (data[i * 4 + 1] << 8) |
      (data[i * 4 + 2] << 16) |
      (data[i * 4 + 3] << 24);
    k = Math.imul(k, 0xcc9e2d51);
    k = (k << 15) | (k >>> 17);
    k = Math.imul(k, 0x1b873593);
    h ^= k;
    h = (h << 13) | (h >>> 19);
    h = Math.imul(h, 5) + 0xe6546b64;
  }

  let k = 0;
  const tail = blocks * 4;
  switch (data.length & 3) {
    case 3:
      k ^= data[tail + 2] << 16;
    // falls through
    case 2:
      k ^= data[tail + 1] << 8;
    // falls through
    case 1:
      k ^= data[tail];
      k = Math.imul(k, 0xcc9e2d51);
      k = (k << 15) | (k >>> 17);
      k = Math.imul(k, 0x1b873593);
      h ^= k;
  }

  h ^= data.length;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

// Which of the 100 buckets a user falls in for a flag. The flag key is part of
// the hash so the same users are not first in line for every rollout.
export function bucket(flagKey: string, userId: string): number {
  return murmur3(`${flagKey}:${userId}`) % 100;
}

export function evaluate(flag: FlagConfig, user: User): boolean {
  if (!flag.enabled) return false;
  for (const rule of flag.rules) {
    const value = user[rule.attribute];
    const listed = value !== undefined && rule.values.includes(String(value));
    if (listed !== (rule.op === 'in')) return false;
  }
  // a user's bucket never changes, so raising the rollout only ever adds users
  return bucket(flag.key, user.id) < flag.rollout;
}
