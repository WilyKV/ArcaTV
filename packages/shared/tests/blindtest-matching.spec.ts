import { describe, expect, it } from 'vitest';

import { fuzzyTolerance, isFuzzyMatch, levenshtein, normalizeTitle } from '../src/blindtest/matching.js';

describe('normalizeTitle', () => {
  it('lower-cases and strips accents', () => {
    expect(normalizeTitle('Amélie')).toBe('amelie');
    expect(normalizeTitle('LA CASA DE PAPEL')).toBe('casa de papel');
  });

  it('drops a leading article', () => {
    expect(normalizeTitle('The Office')).toBe('office');
    expect(normalizeTitle('Les Revenants')).toBe('revenants');
    expect(normalizeTitle("L'Odyssée")).toBe('odyssee');
  });

  it('removes punctuation and collapses whitespace', () => {
    expect(normalizeTitle('Marvel’s Agents  of   S.H.I.E.L.D.')).toBe('marvel s agents of s h i e l d');
  });

  it('returns empty string for punctuation-only input', () => {
    expect(normalizeTitle('!!!')).toBe('');
  });
});

describe('levenshtein', () => {
  it('is 0 for identical strings', () => {
    expect(levenshtein('abc', 'abc')).toBe(0);
  });

  it('counts single edits', () => {
    expect(levenshtein('kitten', 'sitten')).toBe(1);
    expect(levenshtein('kitten', 'sitting')).toBe(3);
  });

  it('handles empty strings', () => {
    expect(levenshtein('', 'abc')).toBe(3);
    expect(levenshtein('abc', '')).toBe(3);
  });
});

describe('fuzzyTolerance', () => {
  it('is strict for very short answers and looser for longer ones', () => {
    expect(fuzzyTolerance(3)).toBe(0);
    expect(fuzzyTolerance(6)).toBe(1);
    expect(fuzzyTolerance(20)).toBeGreaterThan(1);
  });
});

describe('isFuzzyMatch', () => {
  it('matches exact titles ignoring case, accents and articles', () => {
    expect(isFuzzyMatch('the office', 'The Office')).toBe(true);
    expect(isFuzzyMatch('amelie', 'Amélie')).toBe(true);
  });

  it('tolerates small typos on longer titles', () => {
    expect(isFuzzyMatch('breking bad', 'Breaking Bad')).toBe(true);
    expect(isFuzzyMatch('game of thrones', 'Game of Thrones')).toBe(true);
  });

  it('rejects genuinely different titles', () => {
    expect(isFuzzyMatch('friends', 'Breaking Bad')).toBe(false);
    expect(isFuzzyMatch('dark', 'Lost')).toBe(false);
  });

  it('never matches a blank guess', () => {
    expect(isFuzzyMatch('', 'Anything')).toBe(false);
    expect(isFuzzyMatch('   ', 'Anything')).toBe(false);
  });
});
