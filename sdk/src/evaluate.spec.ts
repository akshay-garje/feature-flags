import { bucket, evaluate, type FlagConfig, murmur3 } from './evaluate.ts';

const flag = (overrides: Partial<FlagConfig> = {}): FlagConfig => ({
  key: 'new-checkout',
  enabled: true,
  rollout: 100,
  rules: [],
  ...overrides,
});

const users = Array.from({ length: 10_000 }, (_, i) => ({ id: `user-${i}` }));

describe('murmur3', () => {
  // reference values for MurmurHash3_x86_32
  it.each([
    ['', 0, 0],
    ['', 1, 0x514e28b7],
    ['a', 0, 0x3c2569b2],
    ['abc', 0, 0xb3dd93fa],
    ['abcd', 0, 0x43ed676a],
    ['Hello, world!', 0, 0xc0363e43],
    ['The quick brown fox jumps over the lazy dog', 0, 0x2e4ff723],
  ])('murmur3(%j, %i)', (input, seed, expected) => {
    expect(murmur3(input, seed)).toBe(expected);
  });
});

describe('evaluate', () => {
  it('is off for everyone when the flag is disabled', () => {
    const off = flag({ enabled: false });
    expect(users.some((user) => evaluate(off, user))).toBe(false);
  });

  it('is on for everyone at 100% and for no one at 0%', () => {
    expect(users.every((user) => evaluate(flag(), user))).toBe(true);
    expect(users.some((user) => evaluate(flag({ rollout: 0 }), user))).toBe(
      false,
    );
  });

  it.each([5, 25, 50, 90])('reaches about %i%% of users', (rollout) => {
    const on = users.filter((user) => evaluate(flag({ rollout }), user)).length;
    expect(Math.abs(on / users.length - rollout / 100)).toBeLessThan(0.015);
  });

  it('gives the same answer for the same user every time', () => {
    const half = flag({ rollout: 50 });
    for (const user of users.slice(0, 200)) {
      expect(evaluate(half, user)).toBe(evaluate(half, { ...user }));
    }
  });

  it('only adds users when the rollout goes up', () => {
    const at25 = users.filter((user) => evaluate(flag({ rollout: 25 }), user));
    expect(at25.every((user) => evaluate(flag({ rollout: 50 }), user))).toBe(
      true,
    );
  });

  it('picks different users for different flags', () => {
    const a = users.filter((u) => bucket('flag-a', u.id) < 50);
    const both = a.filter((u) => bucket('flag-b', u.id) < 50);
    // independent 50% rollouts should overlap on about half
    expect(Math.abs(both.length / a.length - 0.5)).toBeLessThan(0.03);
  });

  it('applies "in" and "not_in" rules, and needs all of them to match', () => {
    const rules = flag({
      rules: [
        { attribute: 'plan', op: 'in', values: ['pro', 'team'] },
        { attribute: 'country', op: 'not_in', values: ['DE'] },
      ],
    });
    expect(evaluate(rules, { id: '1', plan: 'pro', country: 'IN' })).toBe(true);
    expect(evaluate(rules, { id: '1', plan: 'free', country: 'IN' })).toBe(
      false,
    );
    expect(evaluate(rules, { id: '1', plan: 'pro', country: 'DE' })).toBe(
      false,
    );
  });

  it('treats a missing attribute as not in the list', () => {
    const isPro = flag({
      rules: [{ attribute: 'plan', op: 'in', values: ['pro'] }],
    });
    const notPro = flag({
      rules: [{ attribute: 'plan', op: 'not_in', values: ['pro'] }],
    });
    expect(evaluate(isPro, { id: '1' })).toBe(false);
    expect(evaluate(notPro, { id: '1' })).toBe(true);
  });

  it('compares numbers and booleans by their text form', () => {
    const beta = flag({
      rules: [{ attribute: 'beta', op: 'in', values: ['true'] }],
    });
    expect(evaluate(beta, { id: '1', beta: true })).toBe(true);
    expect(evaluate(beta, { id: '1', beta: false })).toBe(false);
  });
});
