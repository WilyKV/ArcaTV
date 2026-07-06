/**
 * Pure domain policy — no I/O, no TMDB client, no clock singleton: it only
 * ever sees a query and a pre-fetched list of candidates (e.g. TMDB search
 * results) and decides what to do with them (InitialPrompt.md §5 "Résolution
 * des métadonnées").
 *
 * Conservative matching: normalize casing, accents, leading articles and
 * punctuation; tolerate the release/air year being off by up to
 * `yearToleranceInYears`; require a high confidence score to auto-match; and
 * NEVER silently resolve a remake (same normalized title, different years) to
 * the wrong entry — without a year to discriminate, or with a year that
 * doesn't clearly point at one candidate, the outcome is `ambiguous`, never a
 * guessed `matched`.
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
      score: this.scoreCandidate(query, candidate, normalizedQueryTitle),
    }));

    const plausible = scored.filter((entry) => entry.score >= this.ambiguousScoreThreshold);
    if (plausible.length === 0) {
      return { decision: 'not_found' };
    }

    const winners = plausible.filter((entry) => entry.score >= this.matchScoreThreshold);
    const singleWinner = winners.length === 1 ? winners[0] : undefined;
    if (singleWinner !== undefined && !this.isUncorroboratedGenericTitle(normalizedQueryTitle, query.year)) {
      return { decision: 'matched', candidate: singleWinner.candidate, score: singleWinner.score };
    }

    return {
      decision: 'ambiguous',
      candidates: plausible.map(
        (entry): ScoredTitleMatchCandidate<C> => ({ ...entry.candidate, score: entry.score }),
      ),
    };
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
