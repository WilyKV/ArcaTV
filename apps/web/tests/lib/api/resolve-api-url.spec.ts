import { describe, expect, it } from 'vitest';

import { resolveApiUrl } from '../../../src/lib/api/client.js';

/**
 * Separate from client.spec.ts: proves `resolveApiUrl` handles a RELATIVE
 * API base (e.g. `/api/v1`, used in prod behind a single-origin reverse
 * proxy) by resolving it against `window.location.origin`, while an
 * ABSOLUTE base (e.g. `http://localhost:3080/api/v1`, used in dev) is left
 * untouched — the `URL` constructor ignores its second argument once the
 * first is already absolute.
 */
describe('resolveApiUrl', () => {
  it('resolves a relative base against window.location.origin', () => {
    const url = resolveApiUrl('/api/v1', '/widgets');

    expect(url.origin).toBe(window.location.origin);
    expect(url.pathname).toBe('/api/v1/widgets');
  });

  it('leaves an absolute base untouched regardless of window.location.origin', () => {
    const url = resolveApiUrl('http://localhost:3080/api/v1', '/widgets');

    expect(url.toString()).toBe('http://localhost:3080/api/v1/widgets');
  });
});
