import type { CreateFlagDto } from '../flags/flags.dto.js';

// what a fresh demo sandbox starts with; the web app's sample shop reads these keys
export const SAMPLE_FLAGS: CreateFlagDto[] = [
  {
    key: 'new-checkout',
    name: 'One-page checkout',
    description: 'Replaces the cart page with a single checkout panel.',
    enabled: false,
    rollout: 100,
    rules: [],
  },
  {
    key: 'free-shipping-banner',
    name: 'Free shipping banner',
    description: 'Shows the banner at the top of the shop.',
    enabled: true,
    rollout: 100,
    rules: [],
  },
  {
    key: 'pro-discount',
    name: 'Pro member discount',
    description: '15% off for customers on the pro plan.',
    enabled: true,
    rollout: 100,
    rules: [{ attribute: 'plan', op: 'in', values: ['pro'] }],
  },
  {
    key: 'recommendations',
    name: 'Product recommendations',
    description: 'A "you may also like" row under the product list.',
    enabled: true,
    rollout: 25,
    rules: [],
  },
];
