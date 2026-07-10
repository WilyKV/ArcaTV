/**
 * Pure domain date parser — no I/O, no clock singleton. TV Time's GDPR
 * export mixes three date encodings across its various CSV files
 * (docs/import-schema.md §5.4):
 *
 *   1. `YYYY-MM-DD HH:MM:SS`, always UTC (e.g. `created_at`, `updated_at`).
 *   2. Epoch microseconds as a plain integer string
 *      (e.g. `followed_at=1660438820605345`).
 *   3. Epoch microseconds in scientific-notation float form
 *      (e.g. `watch_date:1.660438709381658e+15` inside a Go-map).
 *
 * A malformed/unrecognized/empty value must NEVER throw — it is reported as
 * `null` so the calling parser can flag the item as invalid without
 * crashing the whole import (InitialPrompt.md §5 "robustesse").
 */

const NAIVE_DATE_TIME_PATTERN = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/;
const EPOCH_INTEGER_PATTERN = /^\d+$/;
const EPOCH_SCIENTIFIC_PATTERN = /^\d+(\.\d+)?[eE][+-]?\d+$/;

/** Parses a TV Time date value into an ISO 8601 UTC string, or `null`. */
export function parseTvTimeDate(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return null;
  }

  const naiveMatch = NAIVE_DATE_TIME_PATTERN.exec(trimmed);
  if (naiveMatch) {
    return parseNaiveUtcDateTime(naiveMatch);
  }

  if (EPOCH_INTEGER_PATTERN.test(trimmed) || EPOCH_SCIENTIFIC_PATTERN.test(trimmed)) {
    return parseEpochMicroseconds(trimmed);
  }

  return null;
}

function parseNaiveUtcDateTime(match: RegExpExecArray): string | null {
  const [, year, month, day, hour, minute, second] = match;
  if (!year || !month || !day || !hour || !minute || !second) {
    return null;
  }

  const milliseconds = Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second),
  );
  if (Number.isNaN(milliseconds)) {
    return null;
  }
  return new Date(milliseconds).toISOString();
}

function parseEpochMicroseconds(value: string): string | null {
  const microseconds = Number(value);
  if (!Number.isFinite(microseconds)) {
    return null;
  }

  const date = new Date(microseconds / 1000);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return date.toISOString();
}
