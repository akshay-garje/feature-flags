import type { User } from '@flags/sdk';

export interface ShopUser extends User {
  name?: string;
  country: string;
  plan: string;
}

export const ATTRIBUTES: Record<string, string[]> = {
  plan: ['free', 'pro'],
  country: ['IN', 'US', 'DE', 'BR'],
};

const NAMES: Record<number, string> = {
  1: 'Ben',
  2: 'Carla',
  3: 'Dmitri',
  12: 'Asha',
};

// 400 made-up customers, every third one on the pro plan. With fewer, a
// 25% rollout visibly lands a few points off just by chance.
export const USERS: ShopUser[] = Array.from({ length: 400 }, (_, i) => {
  const n = i + 1;
  return {
    id: `user-${n}`,
    name: NAMES[n],
    country: ATTRIBUTES.country[n % 4],
    plan: n % 3 === 0 ? 'pro' : 'free',
  };
});

export const PERSONAS = USERS.filter((user) => user.name);
