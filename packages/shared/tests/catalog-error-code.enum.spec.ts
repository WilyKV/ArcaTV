import { describe, expect, it } from 'vitest';

import { CatalogErrorCode, catalogErrorCodeSchema } from '../src/enums/catalog-error-code.enum.js';

describe('catalogErrorCodeSchema', () => {
  it.each(Object.values(CatalogErrorCode))('accepts the "%s" member', (value) => {
    expect(catalogErrorCodeSchema.safeParse(value).success).toBe(true);
  });

  it('rejects a code that is not part of the catalog error contract', () => {
    expect(catalogErrorCodeSchema.safeParse('SOMETHING_ELSE').success).toBe(false);
  });

  it('rejects a lowercase variant of a valid code (case-sensitive)', () => {
    expect(catalogErrorCodeSchema.safeParse('media_not_found').success).toBe(false);
  });

  it('exposes exactly the three documented members (MEDIA_NOT_FOUND, TMDB_UNAVAILABLE, AMBIGUOUS_MATCH)', () => {
    expect(Object.values(CatalogErrorCode).sort()).toEqual(
      ['AMBIGUOUS_MATCH', 'MEDIA_NOT_FOUND', 'TMDB_UNAVAILABLE'].sort(),
    );
  });
});
