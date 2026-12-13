import { normalizeTitle } from './matching.js';

/**
 * Redacts a synopsis so it can be shown as a blind-test prompt without giving
 * the answer away. The exact title words are always masked; in aggressive mode
 * (hard difficulty) capitalized mid-sentence words — usually character/place
 * names — are masked too, since those are strong give-aways. Pure and
 * deterministic. Returns the overview with masked words replaced by a run of
 * block glyphs of comparable length.
 */

const REDACTION_CHAR = '█';
const MIN_SECRET_LENGTH = 3;
const MAX_BLOCK_LENGTH = 12;

/** A word → its accent/case/punctuation-stripped comparison key. */
function wordKey(word: string): string {
  return word
    .normalize('NFD')
    .replace(/[̀-ͯ]/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/gu, '');
}

function maskFor(word: string): string {
  const len = Math.min(Math.max(word.length, 2), MAX_BLOCK_LENGTH);
  return REDACTION_CHAR.repeat(len);
}

/**
 * The set of comparison keys drawn from a title that must never appear in a
 * shown synopsis: every significant word of the title (>= 3 chars), both with
 * and without a leading article. E.g. "The Office" → {office}, "Breaking Bad" →
 * {breaking, bad}.
 */
export function titleSecretKeys(title: string): Set<string> {
  const keys = new Set<string>();
  const push = (source: string): void => {
    for (const raw of source.split(/\s+/u)) {
      const key = wordKey(raw);
      if (key.length >= MIN_SECRET_LENGTH) keys.add(key);
    }
  };
  push(title);
  push(normalizeTitle(title));
  return keys;
}

function isCapitalized(word: string): boolean {
  const first = word[0];
  return first !== undefined && first !== first.toLowerCase() && first === first.toUpperCase();
}

/**
 * @param overview  the raw synopsis text.
 * @param title     the correct answer, whose words are always masked.
 * @param options.aggressive  also mask capitalized mid-sentence words (names).
 */
export function redactSynopsis(
  overview: string,
  title: string,
  options: { readonly aggressive?: boolean } = {},
): string {
  const secrets = titleSecretKeys(title);
  const aggressive = options.aggressive ?? false;

  // Split into alternating word / separator segments so punctuation and spacing
  // survive verbatim; only word segments are candidates for masking.
  const segments = overview.match(/[\p{L}\p{N}]+|[^\p{L}\p{N}]+/gu) ?? [];
  let sentenceStart = true;

  const out = segments.map((segment) => {
    const isWord = /[\p{L}\p{N}]/u.test(segment);
    if (!isWord) {
      if (/[.!?\n]/u.test(segment)) sentenceStart = true;
      return segment;
    }

    const atSentenceStart = sentenceStart;
    sentenceStart = false;

    const key = wordKey(segment);
    const isSecret = key.length > 0 && secrets.has(key);
    const isName = aggressive && !atSentenceStart && segment.length >= MIN_SECRET_LENGTH && isCapitalized(segment);

    return isSecret || isName ? maskFor(segment) : segment;
  });

  return out.join('');
}
