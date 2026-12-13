/**
 * RED phase — Library pagination (generic Pagination UI, i18n wiring lock).
 *
 * Production code under test does not exist yet: the `common.pagination.*` keys
 * in BOTH src/i18n/locales/fr.json and en.json.
 *
 * This spec verifies fr/en SYMMETRY by reading the raw resource bundles (not
 * via t(), which would silently fall back fr<-en and hide a missing key).
 * Every key the generic Pagination component relies on must be DEFINED in both
 * locales. Mirrors tests/features/import/import-i18n.spec.ts.
 *
 * ────────────────────────────────────────────────────────────────────────
 * NOTE FOR THE GREEN-PHASE DEVELOPER — i18n keys to add to BOTH locales,
 * under the existing shared `common` namespace (next to `common.loading`):
 *
 *   common.pagination.previous       (aria-label of the "previous" button)
 *   common.pagination.next           (aria-label of the "next" button)
 *   common.pagination.pageIndicator  ("Page {{page}} / {{total}}")
 *
 * Placement rationale: Pagination is a GENERIC components/ui primitive meant
 * to be reused across paged screens (library today, favorites/search later),
 * so its copy belongs under the shared `common.*` namespace rather than the
 * feature-scoped `library.*` one.
 *
 * Suggested values (Green may adjust wording, but keep {{page}}/{{total}}):
 *   fr: previous "Précédent", next "Suivant", pageIndicator "Page {{page}} / {{total}}"
 *   en: previous "Previous",  next "Next",    pageIndicator "Page {{page}} / {{total}}"
 * ────────────────────────────────────────────────────────────────────────
 */
import { describe, expect, it } from 'vitest';

import i18n from '../../../src/i18n/index.js';

const REQUIRED_KEYS = [
  'common.pagination.previous',
  'common.pagination.next',
  'common.pagination.pageIndicator',
] as const;

function resolve(bundle: unknown, dottedKey: string): unknown {
  return dottedKey.split('.').reduce<unknown>((node, segment) => {
    if (node !== null && typeof node === 'object' && segment in node) {
      return (node as Record<string, unknown>)[segment];
    }
    return undefined;
  }, bundle);
}

describe('pagination i18n symmetry', () => {
  const fr: unknown = i18n.getResourceBundle('fr', 'translation');
  const en: unknown = i18n.getResourceBundle('en', 'translation');

  it.each(REQUIRED_KEYS)('should define "%s" in the fr locale', (key) => {
    expect(resolve(fr, key), `fr locale is missing "${key}"`).toBeDefined();
  });

  it.each(REQUIRED_KEYS)('should define "%s" in the en locale', (key) => {
    expect(resolve(en, key), `en locale is missing "${key}"`).toBeDefined();
  });

  it('should interpolate {{page}} and {{total}} into the page indicator', () => {
    const rendered = i18n.t('common.pagination.pageIndicator', { page: 3, total: 7 });

    expect(rendered).toContain('3');
    expect(rendered).toContain('7');
  });
});
