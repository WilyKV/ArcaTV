/**
 * Deterministic pseudo-randomness for the blind test — the whole point of a
 * shareable "seed" is that the SAME seed always produces the SAME playlist (same
 * media, same order, same QCM distractors) on every device, so two players can
 * compete on an identical run and a "défi du jour" is the same for everyone.
 *
 * Same maths as the gamification daily-challenges picker (FNV-1a hash + LCG
 * shuffle, see gamification/challenges.ts) — kept here as its own tiny module so
 * the blind test never depends on `Math.random()`/`Date.now()` and stays a pure,
 * reproducible function of its seed.
 */

/** Small, stable string hash (FNV-1a) → non-negative 32-bit int. */
export function hashSeed(seed: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * A tiny linear-congruential generator. `next()` returns a float in [0, 1); the
 * state is advanced deterministically so a given seed replays the exact same
 * sequence. Not cryptographic — it only needs to be stable and well-spread for
 * shuffling a small library.
 */
export interface Rng {
  /** Next float in [0, 1). */
  next(): number;
  /** Next integer in [0, boundExclusive). Returns 0 when the bound is <= 0. */
  int(boundExclusive: number): number;
}

export function createRng(seed: number | string): Rng {
  let state = (typeof seed === 'string' ? hashSeed(seed) : seed >>> 0) || 1;
  const next = (): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
  return {
    next,
    int: (boundExclusive: number): number => {
      if (boundExclusive <= 0) return 0;
      return Math.floor(next() * boundExclusive);
    },
  };
}

/**
 * Deterministic Fisher-Yates shuffle driven by `rng`. Pure (returns a new
 * array), terminating (fixed iterations) — never mutates its input.
 */
export function shuffleWith<T>(items: readonly T[], rng: Rng): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = rng.int(i + 1);
    const tmp = out[i] as T;
    out[i] = out[j] as T;
    out[j] = tmp;
  }
  return out;
}

/** Convenience: seed → shuffled copy, for callers that don't need the Rng handle. */
export function seededShuffle<T>(items: readonly T[], seed: number | string): T[] {
  return shuffleWith(items, createRng(seed));
}
