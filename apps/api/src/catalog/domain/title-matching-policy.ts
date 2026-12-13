/**
 * Pure domain policy — no I/O, no TMDB client, no clock singleton: it only
 * ever sees a query and a pre-fetched list of candidates (e.g. TMDB search
 * results) and decides what to do with them (InitialPrompt.md §5 "Résolution
 * des métadonnées").
 *
 * Exact-title-wins matching: normalize casing, accents, leading articles and
 * punctuation, then let the EXACT normalized title decide first and use the
 * year only to break a tie between several exact-title candidates —
 * 1. exactly one exact-title candidate always wins, however imprecise
 *    (or absent) its year is (e.g. a title with a null or far-off year is
 *    still the obvious answer when it is the only exact-title candidate);
 * 2. several exact-title candidates: the one closest to the query year wins,
 *    but only if that closest candidate is unique — a genuine tie (same
 *    year, equidistant years, or no query year to compare against) stays
 *    `ambiguous`, never a guessed `matched`;
 * 3. candidates that are only a partial/substring/word-overlap match can
 *    never outrank an exact title, and can never manufacture ambiguity
 *    against a lone exact-title candidate either — they fall back to the
 *    previous conservative score-threshold-based `ambiguous`/`not_found`
 *    logic when there is no exact-title candidate at all.
 *
 * A short/generic normalized title (`genericTitleMaxLength` or shorter, e.g.
 * "It") without a query year is never auto-matched even if it is the sole
 * exact-title candidate — a short title alone is not enough corroboration.
 *
 * Generic over the candidate shape (`C extends BaseTitleMatchCandidate`) so
 * callers can pass richer objects (e.g. TMDB search hits carrying
 * `posterPath`/`mediaType`) straight through and get them back unchanged on
 * the winning/candidate side, instead of this policy re-shaping them.
 */

export interface BaseTitleMatchCandidate {
  tmdbId: number;
  title: string;
  originalTitle: string | null;
  year: number | null;
}

export interface TitleMatchQuery {
  title: string;
  year: number | null;
}

export type ScoredTitleMatchCandidate<C extends BaseTitleMatchCandidate> = C & { score: number };

export type TitleMatchDecision<C extends BaseTitleMatchCandidate> =
  | { decision: 'matched'; candidate: C; score: number }
  | { decision: 'ambiguous'; candidates: Array<ScoredTitleMatchCandidate<C>> }
  | { decision: 'not_found' };

export interface TitleMatchingPolicyConfig {
  /** Tolerated absolute difference (in years) between query and candidate year. Default 1. */
  yearToleranceInYears?: number;
  /** Minimum score (inclusive) to auto-match. Default 0.9. */
  matchScoreThreshold?: number;
  /** Minimum score (inclusive) to be considered a plausible (ambiguous) candidate at all. Default 0.5. */
  ambiguousScoreThreshold?: number;
  /**
   * Normalized titles this short or shorter (e.g. "It") are never auto-matched
   * without a query year — a short/generic title alone is not enough
   * corroboration. Default 3.
   */
  genericTitleMaxLength?: number;
}

const LEADING_ARTICLES = ['the', 'la', 'le', 'les', 'a', 'an'];

/** Full-credit year factor for an exact year match; degrades from there. */
const EXACT_YEAR_FACTOR = 1;
const WITHIN_TOLERANCE_YEAR_FACTOR = 0.95;
const UNKNOWN_YEAR_FACTOR = 0.65;
const OUT_OF_TOLERANCE_PENALTY_PER_YEAR = 0.25;

/** Substring/partial title overlap — plausible, never enough alone to auto-match. */
const SUBSTRING_TITLE_SCORE = 0.6;
/** Partial-word-overlap ceiling — always below the ambiguous threshold by default. */
const WORD_OVERLAP_TITLE_SCORE = 0.3;

export class TitleMatchingPolicy {
  private readonly yearToleranceInYears: number;
  private readonly matchScoreThreshold: number;
  private readonly ambiguousScoreThreshold: number;
  private readonly genericTitleMaxLength: number;

  constructor(config: TitleMatchingPolicyConfig = {}) {
    this.yearToleranceInYears = config.yearToleranceInYears ?? 1;
    this.matchScoreThreshold = config.matchScoreThreshold ?? 0.9;
    this.ambiguousScoreThreshold = config.ambiguousScoreThreshold ?? 0.5;
    this.genericTitleMaxLength = config.genericTitleMaxLength ?? 3;
  }

  /** Lowercases, strips diacritics/punctuation/emoji, collapses whitespace, and drops a leading article. */
  normalize(title: string): string {
    const withoutDiacritics = title.normalize('NFD').replace(/[\u0300-\u036f]/gu, '');
    const alphanumericOnly = withoutDiacritics.toLowerCase().replace(/[^a-z0-9\s]/gu, ' ');
    const collapsed = alphanumericOnly.replace(/\s+/gu, ' ').trim();
    return this.stripLeadingArticle(collapsed);
  }

  decide<C extends BaseTitleMatchCandidate>(
    query: TitleMatchQuery,
    candidates: C[],
  ): TitleMatchDecision<C> {
    if (candidates.length === 0) {
      return { decision: 'not_found' };
    }

    const normalizedQueryTitle = this.normalize(query.title);
    // Kept as `{ candidate, score }` pairs rather than merging `score` onto
    // `candidate` up front: TypeScript cannot precisely re-derive the
    // original `C` from a generic intersection (`C & { score: number }`)
    // once a key has been *removed* from it (e.g. via `{ score, ...rest }`),
    // which previously forced an `as unknown as C` cast on the `matched`
    // branch below. Keeping the original `candidate: C` reference alongside
    // its score sidesteps that entirely — no destructuring, no cast.
    const scored = candidates.map((candidate) => ({
      candidate,
      titleScore: this.titleScore(normalizedQueryTitle, this.normalize(candidate.title)),
      score: this.scoreCandidate(query, candidate, normalizedQueryTitle),
    }));

    const isUncorroboratedGeneric = this.isUncorroboratedGenericTitle(normalizedQueryTitle, query.year);
    if (!isUncorroboratedGeneric) {
      const exactWinner = this.pickExactTitleWinner(scored, query.year);
      if (exactWinner !== undefined) {
        return { decision: 'matched', candidate: exactWinner.candidate, score: exactWinner.score };
      }
    }

    return this.decideFromScores(scored);
  }

  private decideFromScores<C extends BaseTitleMatchCandidate>(
    scored: Array<{ candidate: C; titleScore: number; score: number }>,
  ): TitleMatchDecision<C> {
    const plausible = scored.filter((entry) => entry.score >= this.ambiguousScoreThreshold);
    if (plausible.length === 0) {
      return { decision: 'not_found' };
    }
    return {
      decision: 'ambiguous',
      candidates: plausible.map(
        (entry): ScoredTitleMatchCandidate<C> => ({ ...entry.candidate, score: entry.score }),
      ),
    };
  }

  /**
   * Among candidates whose normalized title exactly equals the query's
   * (`titleScore === 1`): a lone exact-title candidate always wins,
   * whatever its year — the whole point of this fix is that title
   * exactness alone is enough corroboration when there is nothing else to
   * discriminate against. Several exact-title candidates are disambiguated
   * by whichever is strictly closest to the query year, still gated by
   * `matchScoreThreshold` as a confidence floor on that tie-break; a tie
   * (or no query year to compare against) yields `undefined`, deferring to
   * the conservative score-based ambiguous/not_found path.
   */
  private pickExactTitleWinner<C extends BaseTitleMatchCandidate>(
    scored: Array<{ candidate: C; titleScore: number; score: number }>,
    queryYear: number | null,
  ): { candidate: C; titleScore: number; score: number } | undefined {
    const exactCandidates = scored.filter((entry) => entry.titleScore === 1);
    if (exactCandidates.length === 0) {
      return undefined;
    }
    if (exactCandidates.length === 1) {
      return exactCandidates[0];
    }
    if (queryYear === null) {
      return undefined;
    }
    const closest = this.closestByYear(exactCandidates, queryYear);
    return closest !== undefined && closest.score >= this.matchScoreThreshold ? closest : undefined;
  }

  private closestByYear<C extends BaseTitleMatchCandidate>(
    exactCandidates: Array<{ candidate: C; titleScore: number; score: number }>,
    queryYear: number,
  ): { candidate: C; titleScore: number; score: number } | undefined {
    const withKnownYear = exactCandidates.filter((entry) => entry.candidate.year !== null);
    if (withKnownYear.length === 0) {
      return undefined;
    }
    const diffs = withKnownYear.map((entry) => Math.abs(queryYear - (entry.candidate.year as number)));
    const minDiff = Math.min(...diffs);
    const closest = withKnownYear.filter((_entry, index) => diffs[index] === minDiff);
    return closest.length === 1 ? closest[0] : undefined;
  }

  private isUncorroboratedGenericTitle(normalizedQueryTitle: string, queryYear: number | null): boolean {
    return normalizedQueryTitle.length <= this.genericTitleMaxLength && queryYear === null;
  }

  private scoreCandidate<C extends BaseTitleMatchCandidate>(
    query: TitleMatchQuery,
    candidate: C,
    normalizedQueryTitle: string,
  ): number {
    const titleScore = this.titleScore(normalizedQueryTitle, this.normalize(candidate.title));
    const yearFactor = this.yearFactor(query.year, candidate.year);
    return titleScore * yearFactor;
  }

  private titleScore(normalizedQueryTitle: string, normalizedCandidateTitle: string): number {
    if (normalizedQueryTitle === normalizedCandidateTitle) {
      return 1;
    }
    if (normalizedQueryTitle.length === 0 || normalizedCandidateTitle.length === 0) {
      return 0;
    }
    if (
      normalizedCandidateTitle.includes(normalizedQueryTitle) ||
      normalizedQueryTitle.includes(normalizedCandidateTitle)
    ) {
      return SUBSTRING_TITLE_SCORE;
    }

    const queryWords = new Set(normalizedQueryTitle.split(' ').filter(Boolean));
    const candidateWords = new Set(normalizedCandidateTitle.split(' ').filter(Boolean));
    const commonWordCount = [...queryWords].filter((word) => candidateWords.has(word)).length;
    if (commonWordCount === 0) {
      return 0;
    }
    const unionSize = new Set([...queryWords, ...candidateWords]).size;
    return WORD_OVERLAP_TITLE_SCORE * (commonWordCount / unionSize);
  }

  private yearFactor(queryYear: number | null, candidateYear: number | null): number {
    if (queryYear === null || candidateYear === null) {
      return UNKNOWN_YEAR_FACTOR;
    }
    const diff = Math.abs(queryYear - candidateYear);
    if (diff === 0) {
      return EXACT_YEAR_FACTOR;
    }
    if (diff <= this.yearToleranceInYears) {
      return WITHIN_TOLERANCE_YEAR_FACTOR;
    }
    const excessYears = diff - this.yearToleranceInYears;
    return Math.max(0, WITHIN_TOLERANCE_YEAR_FACTOR - excessYears * OUT_OF_TOLERANCE_PENALTY_PER_YEAR);
  }

  private stripLeadingArticle(normalizedTitle: string): string {
    for (const article of LEADING_ARTICLES) {
      const prefix = `${article} `;
      if (normalizedTitle.startsWith(prefix)) {
        return normalizedTitle.slice(prefix.length);
      }
    }
    return normalizedTitle;
  }
}
