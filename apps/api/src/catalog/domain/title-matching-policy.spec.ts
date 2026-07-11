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

    // Superseded by the exact-title-wins fix (feat/library-v2): a candidate
    // that is the ONLY exact-title match now always wins regardless of how
    // far its year is from the query's (see the "exact-title resolution"
    // describe below — this is the single-candidate case, cf. case C,
    // "Some Film" 2015/2013). Was `ambiguous`; is now `matched`.
    it('should match the only exact-title candidate even when its year is clearly outside tolerance', () => {
      const result = policy().decide(
        { title: 'Dune', year: 2023 },
        [candidate({ tmdbId: 42, title: 'Dune', year: 2021 })],
      );

      expect(result.decision).toBe('matched');
      if (result.decision === 'matched') {
        expect(result.candidate.tmdbId).toBe(42);
      }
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

    // Superseded by the exact-title-wins fix (feat/library-v2): the original
    // "ambiguous" half of this scenario (a lone exact-title candidate with an
    // out-of-tolerance year) is no longer ambiguous — it now matches (see the
    // test above). Re-pointed at a scenario that is STILL genuinely ambiguous
    // under the new rule — two exact-title candidates equidistant from the
    // query year, an unresolvable tie (cf. "preserving genuine ambiguity"
    // below) — so this test keeps proving that `ambiguous.candidates[*].score`
    // is exposed and stays lower than a clean auto-match's score.
    it('should expose a lower score for ambiguous candidates than for an auto-matched one, given otherwise-equivalent inputs', () => {
      const matched = policy().decide(
        { title: 'Dune', year: 2021 },
        [candidate({ tmdbId: 1, title: 'Dune', year: 2021 })],
      );
      const ambiguous = policy().decide(
        { title: 'Dune', year: 2010 },
        [
          candidate({ tmdbId: 1, title: 'Dune', year: 2009 }),
          candidate({ tmdbId: 2, title: 'Dune', year: 2011 }),
        ],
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
    // Superseded by the exact-title-wins fix (feat/library-v2): a LONE
    // exact-title candidate now matches regardless of matchScoreThreshold —
    // title exactness alone is enough corroboration when there is nothing
    // else to discriminate against (see "exact-title resolution" below) — so
    // the original single-candidate scenario can no longer demonstrate the
    // threshold's effect. matchScoreThreshold still gates the
    // closest-candidate tie-break among SEVERAL exact-title candidates (see
    // `pickExactTitleWinner`), so this test is re-pointed at that remaining
    // path: two exact-title candidates, where the closest one to the query
    // year clears a lenient threshold but not a stricter one.
    it('should turn a would-be tie-break match into ambiguous when constructed with a stricter matchScoreThreshold', () => {
      const lenient = new TitleMatchingPolicy({ matchScoreThreshold: 0.5 });
      const strict = new TitleMatchingPolicy({ matchScoreThreshold: 0.999999 });
      const query = { title: 'Dune', year: 2022 };
      const candidates = [
        candidate({ tmdbId: 1, title: 'Dune', year: 2021 }),
        candidate({ tmdbId: 2, title: 'Dune', year: 2030 }),
      ];

      const lenientResult = lenient.decide(query, candidates);
      expect(lenientResult.decision).toBe('matched');
      if (lenientResult.decision === 'matched') {
        expect(lenientResult.candidate.tmdbId).toBe(1);
      }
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

  /**
   * RED PHASE — import reliability fix (feat/library-v2).
   *
   * Diagnosed defect: `decide()` only returns `matched` when EXACTLY ONE
   * candidate scores at or above `matchScoreThreshold`. Two consequences of
   * that rule silently break real TMDB imports (~307 unresolved films):
   *
   *   1. An exact-title candidate at the exact query year (score 1.0)
   *      coexists with an exact-title candidate ±1 year away (score 0.95,
   *      still >= 0.9) → TWO winners → wrongly `ambiguous`, even though the
   *      exact-year candidate is the obvious answer (e.g. "Hunger" 2009).
   *   2. A lone exact-title candidate whose year is unknown (null, e.g. "A
   *      Minecraft Movie") or shifted by >= 2 years never reaches 0.9 →
   *      ZERO winners → wrongly `ambiguous`, even though it is the only
   *      plausible candidate for that exact title.
   *
   * Target semantics under test — "the exact normalized title always wins;
   * the year is used ONLY to pick among several exact-title candidates":
   *
   *   - A single exact-title candidate always wins, however imprecise
   *     (or absent) its year is.
   *   - Several exact-title candidates: the one closest to the query year
   *     wins, but only if that closest candidate is unique — a genuine tie
   *     (same year, equidistant years, or no query year to compare against)
   *     must still resolve to `ambiguous`.
   *   - Non-exact (substring/partial-word) candidates must never be able to
   *     create, or break, a match: they cannot outrank an exact title, and
   *     they cannot manufacture ambiguity against a lone exact-title
   *     candidate either.
   *
   * These tests assert the *decision* and the *winning candidate* only —
   * never the raw internal score — so the Green phase is free to implement
   * this however it likes (e.g. "best unique exact-title candidate,
   * tie-broken by year proximity").
   */
  describe('exact-title resolution (import reliability fix)', () => {
    describe('preferring the exact release year among several exact-title candidates', () => {
      it('should match the exact-year candidate rather than reporting ambiguous when a same-title ±1-year neighbor also scores highly (RED: currently ambiguous)', () => {
        const result = policy().decide(
          { title: 'Hunger', year: 2009 },
          [
            candidate({ tmdbId: 1, title: 'Hunger', year: 2008 }),
            candidate({ tmdbId: 2, title: 'Hunger', year: 2009 }),
          ],
        );

        expect(result.decision).toBe('matched');
        if (result.decision === 'matched') {
          expect(result.candidate.tmdbId).toBe(2);
        }
      });
    });

    describe('matching the lone exact-title candidate despite an imprecise year', () => {
      it('should match a lone exact-title candidate with a null year rather than reporting ambiguous (RED: currently ambiguous)', () => {
        const result = policy().decide(
          { title: 'A Minecraft Movie', year: 2025 },
          [
            candidate({ tmdbId: 1, title: 'A Minecraft Movie', year: null }),
            // Noise: shares a word with the query but is not the same title —
            // must not be mistaken for a second exact-title candidate.
            candidate({ tmdbId: 2, title: 'Minecraft Story Mode', year: 2025 }),
          ],
        );

        expect(result.decision).toBe('matched');
        if (result.decision === 'matched') {
          expect(result.candidate.tmdbId).toBe(1);
        }
      });

      it('should match a lone exact-title candidate whose year is shifted by 2+ years rather than reporting ambiguous (RED: currently ambiguous)', () => {
        const result = policy().decide(
          { title: 'Some Film', year: 2015 },
          [candidate({ tmdbId: 1, title: 'Some Film', year: 2013 })],
        );

        expect(result.decision).toBe('matched');
        if (result.decision === 'matched') {
          expect(result.candidate.tmdbId).toBe(1);
        }
      });
    });

    describe('ignoring different-titled noise candidates', () => {
      it('should match the exact title and ignore a longer, different-titled sibling', () => {
        const result = policy().decide(
          { title: 'Ant-Man', year: 2015 },
          [
            candidate({ tmdbId: 1, title: 'Ant-Man', year: 2015 }),
            candidate({ tmdbId: 2, title: 'Ant-Man and the Wasp', year: 2018 }),
          ],
        );

        expect(result.decision).toBe('matched');
        if (result.decision === 'matched') {
          expect(result.candidate.tmdbId).toBe(1);
        }
      });
    });

    describe('preserving genuine ambiguity (anti-false-positive guard)', () => {
      it('should stay ambiguous when two exact-title candidates share the exact same year', () => {
        const result = policy().decide(
          { title: 'Escape Room', year: 2019 },
          [
            candidate({ tmdbId: 1, title: 'Escape Room', year: 2019 }),
            candidate({ tmdbId: 2, title: 'Escape Room', year: 2019 }),
          ],
        );

        expect(result.decision).toBe('ambiguous');
        if (result.decision === 'ambiguous') {
          expect(result.candidates.map((c) => c.tmdbId).sort()).toEqual([1, 2]);
        }
      });

      it('should stay ambiguous when two exact-title candidates have different years but the query has no year to discriminate with', () => {
        const result = policy().decide(
          { title: 'Escape Room', year: null },
          [
            candidate({ tmdbId: 1, title: 'Escape Room', year: 2019 }),
            candidate({ tmdbId: 2, title: 'Escape Room', year: 2021 }),
          ],
        );

        expect(result.decision).toBe('ambiguous');
        if (result.decision === 'ambiguous') {
          expect(result.candidates.map((c) => c.tmdbId).sort()).toEqual([1, 2]);
        }
      });

      it('should stay ambiguous when two exact-title candidates are equidistant from the query year', () => {
        const result = policy().decide(
          { title: 'Dune', year: 2010 },
          [
            candidate({ tmdbId: 1, title: 'Dune', year: 2009 }),
            candidate({ tmdbId: 2, title: 'Dune', year: 2011 }),
          ],
        );

        expect(result.decision).toBe('ambiguous');
        if (result.decision === 'ambiguous') {
          expect(result.candidates.map((c) => c.tmdbId).sort()).toEqual([1, 2]);
        }
      });
    });

    describe('never upgrading a non-exact title to a match (anti-false-positive guard)', () => {
      it('should not report matched for a purely partial word-overlap title with no exact-title candidate present', () => {
        const result = policy().decide(
          { title: 'Mission Impossible Rogue Nation', year: 2015 },
          [candidate({ tmdbId: 1, title: 'Mission Impossible Fallout', year: 2018 })],
        );

        expect(result.decision).not.toBe('matched');
      });
    });

    describe('preserving the generic-title-without-year guard', () => {
      it('should stay ambiguous for a short/generic title with no query year even with multiple exact-title candidates', () => {
        const result = policy().decide(
          { title: 'It', year: null },
          [
            candidate({ tmdbId: 1, title: 'It', year: 2017 }),
            candidate({ tmdbId: 2, title: 'It', year: 1990 }),
          ],
        );

        expect(result.decision).toBe('ambiguous');
      });
    });
  });
});
