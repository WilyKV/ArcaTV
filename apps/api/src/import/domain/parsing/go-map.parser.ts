/**
 * Pure domain parser — no I/O. TV Time's GDPR export embeds Go-lang
 * serialized maps in a few string columns (docs/import-schema.md §5.1),
 * most importantly `most_recent_ep_watched` in `tracking-prod-records-v2.csv`:
 *
 *   map[ep_id:500002 ep_no:5 s_no:1 watch_date:1.660438709381658e+15 uuid:dddddddd-dddd-dddd-dddd-dddddddddddd]
 *
 * There is no formal grammar guarantee — this is a best-effort, regex-free
 * extraction of `key:value` pairs. A malformed/foreign string never throws
 * and is reported as `null` rather than silently misinterpreted as a valid,
 * empty result of a completely different kind of input (InitialPrompt.md §5
 * "robustesse").
 */

const MAP_PREFIX = 'map[';
const MAP_SUFFIX = ']';

function extractPair(token: string): [string, string] | null {
  const separatorIndex = token.indexOf(':');
  if (separatorIndex <= 0) {
    return null;
  }
  return [token.slice(0, separatorIndex), token.slice(separatorIndex + 1)];
}

/** Parses a `map[k1:v1 k2:v2 ...]` string into a key/value record, or `null`. */
export function parseGoMap(raw: string): Record<string, string> | null {
  if (!raw.startsWith(MAP_PREFIX) || !raw.endsWith(MAP_SUFFIX)) {
    return null;
  }

  const inner = raw.slice(MAP_PREFIX.length, -MAP_SUFFIX.length).trim();
  const tokens = inner === '' ? [] : inner.split(/\s+/);

  const result: Record<string, string> = {};
  for (const token of tokens) {
    const pair = extractPair(token);
    if (pair !== null) {
      const [key, value] = pair;
      result[key] = value;
    }
  }
  return result;
}
