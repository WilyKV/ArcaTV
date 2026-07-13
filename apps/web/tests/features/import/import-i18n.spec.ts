/**
 * RED phase — M1 import, tranche T-g.7 (i18n wiring lock).
 *
 * Production code under test does not exist yet: the `import.*` and
 * `nav.import` keys in BOTH src/i18n/locales/fr.json and en.json.
 *
 * This spec verifies fr/en SYMMETRY by reading the raw resource bundles (not
 * via t(), which would silently fall back fr<-en and hide a missing en key).
 * Every key the T-g UI relies on must be DEFINED in both locales.
 *
 * ────────────────────────────────────────────────────────────────────────
 * NOTE FOR THE GREEN-PHASE DEVELOPER — i18n keys to add to BOTH locales:
 *
 *   nav.import
 *   import.title
 *   import.intro                 (factual sentence, only allowed "TV Time" UI mention)
 *   import.selectFile            (file input label)
 *   import.upload                (submit button)
 *   import.errors.invalidType
 *   import.errors.fileTooLarge   ({{maxMb}})
 *   import.status.PENDING | PROCESSING | COMPLETED | COMPLETED_WITH_ERRORS | FAILED
 *   import.progress.records      ({{done}} / {{total}})
 *   import.progress.label        (progress bar accessible name — m3)
 *   import.progress.processedOnly ({{done}}, shown when total unknown — m2)
 *   import.report.success
 *   import.report.withErrors
 *   import.report.failed
 *   import.report.processed      ({{count}})
 *   import.report.unresolved     ({{count}})
 *   import.report.summary.shows       (summary block labels — m1)
 *   import.report.summary.episodes
 *   import.report.summary.movies
 *   import.report.summary.favorites
 *   import.report.summary.ratings
 *   import.report.summary.lists
 *   import.history.title
 *   import.empty
 *   import.uploadDisabledActive
 *   import.unresolved.title           (Feature B — {{count}} unresolved records)
 *   import.unresolved.download        ("Download (CSV)" action)
 *   import.unresolved.retry           ("Retry" action)
 *   import.unresolved.retrying        (busy label while a retry is in flight)
 *   import.unresolved.column.row      (per-field labels for the records list)
 *   import.unresolved.column.file
 *   import.unresolved.column.reason
 *   import.unresolved.empty           (no unresolved records left)
 * ────────────────────────────────────────────────────────────────────────
 */
import { describe, expect, it } from 'vitest';

import i18n from '../../../src/i18n/index.js';

const REQUIRED_KEYS = [
  'nav.import',
  'import.title',
  'import.intro',
  'import.selectFile',
  'import.upload',
  'import.errors.invalidType',
  'import.errors.fileTooLarge',
  'import.status.PENDING',
  'import.status.PROCESSING',
  'import.status.COMPLETED',
  'import.status.COMPLETED_WITH_ERRORS',
  'import.status.FAILED',
  'import.progress.records',
  'import.progress.label',
  'import.progress.processedOnly',
  'import.report.success',
  'import.report.withErrors',
  'import.report.failed',
  'import.report.processed',
  'import.report.unresolved',
  'import.report.summary.shows',
  'import.report.summary.episodes',
  'import.report.summary.movies',
  'import.report.summary.favorites',
  'import.report.summary.ratings',
  'import.report.summary.lists',
  'import.history.title',
  'import.empty',
  'import.uploadDisabledActive',
  'import.unresolved.title',
  'import.unresolved.download',
  'import.unresolved.retry',
  'import.unresolved.retrying',
  'import.unresolved.column.row',
  'import.unresolved.column.file',
  'import.unresolved.column.reason',
  'import.unresolved.search',
  'import.unresolved.unknownTitle',
  'import.unresolved.empty',
] as const;

function resolve(bundle: unknown, dottedKey: string): unknown {
  return dottedKey.split('.').reduce<unknown>((node, segment) => {
    if (node !== null && typeof node === 'object' && segment in node) {
      return (node as Record<string, unknown>)[segment];
    }
    return undefined;
  }, bundle);
}

describe('import i18n symmetry', () => {
  const fr: unknown = i18n.getResourceBundle('fr', 'translation');
  const en: unknown = i18n.getResourceBundle('en', 'translation');

  it.each(REQUIRED_KEYS)('should define "%s" in the fr locale', (key) => {
    expect(resolve(fr, key), `fr locale is missing "${key}"`).toBeDefined();
  });

  it.each(REQUIRED_KEYS)('should define "%s" in the en locale', (key) => {
    expect(resolve(en, key), `en locale is missing "${key}"`).toBeDefined();
  });
});
