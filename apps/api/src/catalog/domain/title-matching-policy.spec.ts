import { describe, expect, it } from '@jest/globals';

import { TitleMatchingPolicy } from './title-matching-policy.js';

/**
 * Pure domain policy — no I/O, no TMDB client, no clock singleton: it only
 * ever sees a query and a pre-fetched list of candidates (e.g. TMDB search
 * results) and decides what to do with them (InitialPrompt.md §5 "Résolution
 * des métadonnées": "faire correspondre... En cas d'échec de correspondance:
 * signaler, ne jamais supprimer silencieusement").
 *
 * Decisions this policy encodes (see also InitialPrompt.md and the mission
 * brief): mono-locale fr-FR, conservative matching — normalize casing,
 * accents, leading articles and punctuation, tolerate the release/air year
 * being off by up to `yearToleranceInYears` (default 1), require a high
 * confidence score to auto-match, and NEVER silently resolve a remake
 * (same normalized title, different years) to the wrong entry: without a
 * year to discriminate, or with a year that doesn't clearly point at one
 * candidate, the outcome must be `ambiguous`, never a guessed `matched`.
 *
 * Expected contract for the (not-yet-written) production module:
 *
 *   interface TitleMatchCandidate {
 *     tmdbId: number;
 *     title: string;
 *     originalTitle: string | null;
 *     year: number | null;
 *   }
 *
 *   interface TitleMatchQuery {
 *     title: string;
 *     year: number | null;
 *   }
 *
 *   interface ScoredTitleMatchCandidate extends TitleMatchCandidate {
 *     score: number; // in [0, 1]
 *   }
 *
 *   type TitleMatchDecision =
 *     | { decision: 'matched'; candidate: TitleMatchCandidate; score: number }
 *     | { decision: 'ambiguous'; candidates: ScoredTitleMatchCandidate[] }
 *     | { decision: 'not_found' };
 *
 *   interface TitleMatchingPolicyConfig {
 *     yearToleranceInYears?: number;      // default 1
 *     matchScoreThreshold?: number;       // default e.g. 0.9 — score >= this => matched
 *     ambiguousScoreThreshold?: number;   // default e.g. 0.5 — score >= this (and < matchScoreThreshold) => ambiguous candidate
 *     genericTitleMaxLength?: number;     // default e.g. 3 — normalized titles this short or shorter require year corroboration
 *   }
 *
 *   class TitleMatchingPolicy {
 *     constructor(config?: TitleMatchingPolicyConfig);
 *     normalize(title: string): string;
 *     decide(query: TitleMatchQuery, candidates: TitleMatchCandidate[]): TitleMatchDecision;
 *   }
 */

interface TitleMatchCandidate {
  tmdbId: number;
  title: string;
  originalTitle: string | null;
  year: number | null;
}

function candidate(overrides: Partial<TitleMatchCandidate> = {}): TitleMatchCandidate {
  return {
    tmdbId: 1,
    title: 'Dune',
    originalTitle: null,
    year: 2021,
    ...overrides,
  };
}

function policy(): TitleMatchingPolicy {
  return new TitleMatchingPolicy();
}

describe('TitleMatchingPolicy', () => {
  describe('normalize', () => {
    it('should lowercase the title', () => {
      expect(policy().normalize('DUNE')).toBe(policy().normalize('dune'));
    });

    it('should strip accents/diacritics', () => {
      expect(policy().normalize('Amélie')).toBe(policy().normalize('Amelie'));
    });

    it('should strip a leading English article ("The")', () => {
      expect(policy().normalize('The Office')).toBe(policy().normalize('Office'));
    });

    it('should strip a leading French article ("La")', () => {
      expect(policy().normalize('La Casa de Papel')).toBe(policy().normalize('Casa de Papel'));
    });

    it('should strip punctuation (colons, hyphens)', () => {
      expect(policy().normalize('Spider-Man: No Way Home')).toBe(
        policy().normalize('Spider Man No Way Home'),
      );
    });

    it('should collapse repeated/surrounding whitespace', () => {
      expect(policy().normalize('  Dune   ')).toBe(policy().normalize('Dune'));
    });

    it('should strip emoji and other non-textual special characters without throwing', () => {
      expect(() => policy().normalize('Squid Game 🦑!!!')).not.toThrow();
      expect(policy().normalize('Squid Game 🦑!!!')).toBe(policy().normalize('Squid Game'));
    });

    it('should treat two differently-formatted but semantically identical titles as equal end-to-end', () => {
      expect(policy().normalize('THE MATRIX')).toBe(policy().normalize('  Matrix  '));
    });
  });

  describe('decide — automatic match (above the high confidence threshold)', () => {
    it('should auto-match an exact normalized title with the exact same year', () => {
      const result = policy().decide(
        { title: 'Dune', year: 2021 },
        [candidate({ tmdbId: 42, title: 'Dune', year: 2021 })],
      );

      expect(result.decision).toBe('matched');
      if (result.decision === 'matched') {
        expect(result.candidate.tmdbId).toBe(42);
        expect(result.score).toBeGreaterThan(0);
        expect(result.score).toBeLessThanOrEqual(1);
      }
    });

    it('should auto-match when the year is off by exactly 1 (within the ±1 tolerance)', () => {
      const result = policy().decide(
        { title: 'Dune', year: 2022 },
        [candidate({ tmdbId: 42, title: 'Dune', year: 2021 })],
      );

      expect(result.decision).toBe('matched');
    });

    it('should be case- and accent-insensitive when matching', () => {
      const result = policy().decide(
        { title: 'AMELIE', year: 2001 },
        [candidate({ tmdbId: 7, title: 'Amélie', year: 2001 })],
      );

      expect(result.decision).toBe('matched');
    });

    it('should ignore a leading article difference when matching', () => {
      const result = policy().decide(
        { title: 'Casa de Papel', year: 2017 },
        [candidate({ tmdbId: 9, title: 'La Casa de Papel', year: 2017 })],
      );

      expect(result.decision).toBe('matched');
    });

    it('should resolve a remake correctly when the query year clearly points at one of the two candidates', () => {
      const result = policy().decide(
        { title: 'A Star Is Born', year: 1977 },
        [
          candidate({ tmdbId: 1, title: 'A Star Is Born', year: 1976 }),
          candidate({ tmdbId: 2, title: 'A Star Is Born', year: 2018 }),
        ],
      );

      expect(result.decision).toBe('matched');
      if (result.decision === 'matched') {
        expect(result.candidate.tmdbId).toBe(1);
      }
    });

    it('should pick the exact title over a longer, merely-similar title when both are candidates', () => {
      const result = policy().decide(
        { title: 'Dune', year: 2021 },
        [
          candidate({ tmdbId: 1, title: 'Dune', year: 2021 }),
          candidate({ tmdbId: 2, title: 'Dune Messiah', year: 2021 }),
        ],
      );

      expect(result.decision).toBe('matched');
      if (result.decision === 'matched') {
        expect(result.candidate.tmdbId).toBe(1);
      }
    });

    it('should auto-match a short/generic title when the year corroborates it', () => {
      const result = policy().decide(
        { title: 'It', year: 2017 },
        [
          candidate({ tmdbId: 1, title: 'It', year: 2017 }),
          candidate({ tmdbId: 2, title: 'It', year: 1990 }),
        ],
      );

      expect(result.decision).toBe('matched');
      if (result.decision === 'matched') {
        expect(result.candidate.tmdbId).toBe(1);
      }
    });
  });

  describe('decide — ambiguous (plausible, but not certain enough to auto-match)', () => {
    it('should never silently pick a winner between two remakes sharing the exact same title when no year is given', () => {
      const result = policy().decide(
        { title: 'A Star Is Born', year: null },
        [
          candidate({ tmdbId: 1, title: 'A Star Is Born', year: 1976 }),
          candidate({ tmdbId: 2, title: 'A Star Is Born', year: 2018 }),
        ],
      );

      expect(result.decision).toBe('ambiguous');
      if (result.decision === 'ambiguous') {
        expect(result.candidates.map((c) => c.tmdbId).sort()).toEqual([1, 2]);
      }
    });

    it('should mark a year clearly outside tolerance for the only exact-title candidate as ambiguous rather than matched or not_found', () => {
      const result = policy().decide(
        { title: 'Dune', year: 2023 },
        [candidate({ tmdbId: 42, title: 'Dune', year: 2021 })],
      );

      expect(result.decision).toBe('ambiguous');
    });

    it('should mark a short/generic title without a corroborating year as ambiguous even with a single candidate', () => {
      const result = policy().decide(
        { title: 'It', year: null },
        [candidate({ tmdbId: 1, title: 'It', year: 2017 })],
      );

      expect(result.decision).toBe('ambiguous');
    });

    it('should mark a merely partial/substring title match as ambiguous, never as an auto-match (no silent false positive)', () => {
      const result = policy().decide(
        { title: 'Dune', year: 2021 },
        [candidate({ tmdbId: 2, title: 'Dune Messiah', year: 2021 })],
      );

      expect(result.decision).not.toBe('matched');
    });

    it('should expose a lower score for ambiguous candidates than for an auto-matched one, given otherwise-equivalent inputs', () => {
      const matched = policy().decide(
        { title: 'Dune', year: 2021 },
        [candidate({ tmdbId: 1, title: 'Dune', year: 2021 })],
      );
      const ambiguous = policy().decide(
        { title: 'Dune', year: 2023 },
        [candidate({ tmdbId: 1, title: 'Dune', year: 2021 })],
      );

      expect(matched.decision).toBe('matched');
      expect(ambiguous.decision).toBe('ambiguous');
      if (matched.decision === 'matched' && ambiguous.decision === 'ambiguous') {
        const [ambiguousCandidate] = ambiguous.candidates;
        expect(ambiguousCandidate).toBeDefined();
        expect(matched.score).toBeGreaterThan(ambiguousCandidate?.score ?? Number.POSITIVE_INFINITY);
      }
    });
  });

  describe('decide — not_found (nothing plausible at all)', () => {
    it('should report not_found when there are no candidates', () => {
      const result = policy().decide({ title: 'Anything', year: null }, []);

      expect(result).toEqual({ decision: 'not_found' });
    });

    it('should report not_found when every candidate is completely unrelated to the query title', () => {
      const result = policy().decide(
        { title: 'Nonexistent Title Xyz', year: 2020 },
        [candidate({ tmdbId: 1, title: 'Completely Different Show', year: 2020 })],
      );

      expect(result.decision).toBe('not_found');
    });
  });

  describe('decide — configurable thresholds', () => {
    it('should turn a would-be auto-match into ambiguous when constructed with a stricter matchScoreThreshold', () => {
      const lenient = new TitleMatchingPolicy({ matchScoreThreshold: 0.5 });
      const strict = new TitleMatchingPolicy({ matchScoreThreshold: 0.999999 });
      const query = { title: 'Dune', year: 2022 };
      const candidates = [candidate({ tmdbId: 42, title: 'Dune', year: 2021 })];

      expect(lenient.decide(query, candidates).decision).toBe('matched');
      expect(strict.decide(query, candidates).decision).not.toBe('matched');
    });

    it('should honor a custom yearToleranceInYears', () => {
      const wideTolerance = new TitleMatchingPolicy({ yearToleranceInYears: 5 });

      const result = wideTolerance.decide(
        { title: 'Dune', year: 2025 },
        [candidate({ tmdbId: 42, title: 'Dune', year: 2021 })],
      );

      expect(result.decision).toBe('matched');
    });
  });
});
