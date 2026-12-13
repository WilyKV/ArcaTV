import { describe, expect, it } from 'vitest';

import { redactSynopsis, titleSecretKeys } from '../src/blindtest/redact.js';

const BLOCK = /█/u;

describe('titleSecretKeys', () => {
  it('keeps significant words, dropping short ones and articles', () => {
    expect(titleSecretKeys('The Office')).toEqual(new Set(['the', 'office']));
    expect(titleSecretKeys('Breaking Bad')).toEqual(new Set(['breaking', 'bad']));
  });
});

describe('redactSynopsis', () => {
  it('masks occurrences of the title in the overview', () => {
    const out = redactSynopsis('The Office follows the staff of an office.', 'The Office');
    expect(out).not.toMatch(/office/iu);
    expect(out).toMatch(BLOCK);
  });

  it('preserves surrounding punctuation and non-secret words', () => {
    const out = redactSynopsis('Breaking Bad is a drama.', 'Breaking Bad');
    expect(out).toContain('is a drama.');
    expect(out).not.toMatch(/breaking/iu);
    expect(out).not.toMatch(/\bbad\b/iu);
  });

  it('is accent-insensitive when matching the title', () => {
    const out = redactSynopsis('Amelie is a shy waitress.', 'Amélie');
    expect(out).not.toMatch(/amelie/iu);
  });

  it('leaves non-title text intact in non-aggressive mode', () => {
    const overview = 'A chemistry teacher named Walter turns to crime.';
    const out = redactSynopsis(overview, 'Breaking Bad');
    // "Walter" is a name but not part of the title → visible on easy/normal.
    expect(out).toContain('Walter');
  });

  it('masks capitalized mid-sentence names in aggressive mode', () => {
    const overview = 'A chemistry teacher named Walter turns to crime.';
    const out = redactSynopsis(overview, 'Breaking Bad', { aggressive: true });
    expect(out).not.toContain('Walter');
    expect(out).toMatch(BLOCK);
  });

  it('does not mask the sentence-initial word by capitalization alone', () => {
    const overview = 'Detectives investigate a murder.';
    const out = redactSynopsis(overview, 'True Detective', { aggressive: true });
    // "Detectives" starts the sentence; it must not be masked as a name...
    expect(out.startsWith('Detectives')).toBe(true);
  });
});
