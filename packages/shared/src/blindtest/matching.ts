/**
 * Fuzzy title matching for the free-input answer mode. A player typing "the
 * office" must match "The Office", "breaking bad" must match "Breaking Bad", and
 * a small typo ("breking bad") should still count — but two genuinely different
 * titles must not collide. Pure, deterministic, no locale dependency.
 */

/**
 * Canonicalizes a title for comparison:
 *  - lower-cased and accent-stripped (NFD → drop combining marks), so "Amélie"
 *    matches "amelie";
 *  - punctuation/symbols removed, whitespace collapsed;
 *  - a leading article dropped ("the", "le/la/les/l'", "un/une/a/an") so
 *    "The Wire" matches "wire".
 * Returns "" for input that is only punctuation/spaces.
 */
export function normalizeTitle(value: string): string {
  const base = value
    .normalize('NFD')
    .replace(/[̀-ͯ]/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
  return base.replace(/^(the|le|la|les|l|un|une|a|an)\s+/u, '').trim();
}

/** Classic Levenshtein edit distance (iterative, single-row). */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  let prev = Array.from({ length: b.length + 1 }, (_unused, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const curr = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        (curr[j - 1] as number) + 1,
        (prev[j] as number) + 1,
        (prev[j - 1] as number) + cost,
      );
    }
    prev = curr;
  }
  return prev[b.length] as number;
}

/**
 * Distance tolerance scaled to the answer's length: short titles must be typed
 * almost exactly (a 1-char slip on a 3-letter title is a different word), longer
 * ones forgive a couple of typos. 0 for very short answers, then ~15% of length.
 */
export function fuzzyTolerance(normalizedAnswerLength: number): number {
  if (normalizedAnswerLength <= 3) return 0;
  if (normalizedAnswerLength <= 6) return 1;
  return Math.floor(normalizedAnswerLength * 0.15) + 1;
}

/**
 * True when `guess` is "close enough" to `answer`: exact after normalization, or
 * within the length-scaled edit tolerance. A blank guess never matches.
 */
export function isFuzzyMatch(guess: string, answer: string): boolean {
  const g = normalizeTitle(guess);
  const a = normalizeTitle(answer);
  if (g.length === 0 || a.length === 0) return false;
  if (g === a) return true;
  return levenshtein(g, a) <= fuzzyTolerance(a.length);
}
