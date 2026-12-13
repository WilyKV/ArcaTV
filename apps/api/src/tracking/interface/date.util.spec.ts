import { describe, expect, it } from '@jest/globals';

import { toDateOnlyString } from './date.util.js';

/**
 * review point 7 (UTC-midnight invariant): locks in `toDateOnlyString`'s
 * documented contract — see its own doc comment in date.util.ts for why
 * `.toISOString().slice(0, 10)` is safe given its only real input
 * (`Episode.airDate`, a Postgres `@db.Date` column) is always a UTC-midnight
 * `Date`.
 */
describe('toDateOnlyString', () => {
  it('returns null for a null input', () => {
    expect(toDateOnlyString(null)).toBeNull();
  });

  it('renders a UTC-midnight Date as its own YYYY-MM-DD, unchanged', () => {
    expect(toDateOnlyString(new Date('2024-01-15T00:00:00.000Z'))).toBe('2024-01-15');
  });

  it('renders a UTC-midnight Date across a year boundary correctly', () => {
    expect(toDateOnlyString(new Date('2023-12-31T00:00:00.000Z'))).toBe('2023-12-31');
  });

  it('pads single-digit months and days to two digits', () => {
    expect(toDateOnlyString(new Date('2024-02-03T00:00:00.000Z'))).toBe('2024-02-03');
  });
});
