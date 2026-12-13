import { describe, expect, it } from 'vitest';

import { createRng, hashSeed, seededShuffle, shuffleWith } from '../src/blindtest/rng.js';

describe('hashSeed', () => {
  it('is deterministic and non-negative', () => {
    expect(hashSeed('arcatv')).toBe(hashSeed('arcatv'));
    expect(hashSeed('arcatv')).toBeGreaterThanOrEqual(0);
  });

  it('differs across distinct seeds', () => {
    expect(hashSeed('a')).not.toBe(hashSeed('b'));
  });
});

describe('createRng', () => {
  it('replays the same sequence for the same seed', () => {
    const a = createRng('seed');
    const b = createRng('seed');
    const seqA = Array.from({ length: 5 }, () => a.next());
    const seqB = Array.from({ length: 5 }, () => b.next());
    expect(seqA).toEqual(seqB);
  });

  it('produces floats in [0, 1)', () => {
    const rng = createRng(42);
    for (let i = 0; i < 100; i += 1) {
      const value = rng.next();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('int() stays within bounds and returns 0 for non-positive bounds', () => {
    const rng = createRng('x');
    for (let i = 0; i < 100; i += 1) {
      const value = rng.int(7);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(7);
    }
    expect(rng.int(0)).toBe(0);
    expect(rng.int(-3)).toBe(0);
  });
});

describe('shuffleWith / seededShuffle', () => {
  it('does not mutate the input', () => {
    const input = [1, 2, 3, 4, 5];
    const copy = [...input];
    seededShuffle(input, 'seed');
    expect(input).toEqual(copy);
  });

  it('is a permutation (same multiset)', () => {
    const input = [1, 2, 3, 4, 5, 6, 7, 8];
    const out = seededShuffle(input, 'seed');
    expect([...out].sort((a, b) => a - b)).toEqual(input);
  });

  it('is deterministic for a given seed and varies across seeds', () => {
    const input = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    expect(seededShuffle(input, 'a')).toEqual(seededShuffle(input, 'a'));
    expect(seededShuffle(input, 'a')).not.toEqual(seededShuffle(input, 'b'));
  });

  it('shuffleWith consumes the same rng handle in order', () => {
    const rng = createRng('shared');
    const first = shuffleWith([1, 2, 3], rng);
    const second = shuffleWith([1, 2, 3], rng);
    // Two draws from the same rng generally differ; both are still permutations.
    expect([...first].sort()).toEqual([1, 2, 3]);
    expect([...second].sort()).toEqual([1, 2, 3]);
  });
});
