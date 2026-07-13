import { describe, expect, it } from 'vitest';

import { formatEpisodeCode } from '../../../src/features/calendar/format-episode-code.js';

describe('formatEpisodeCode', () => {
  it('zero-pads single-digit season and episode numbers', () => {
    expect(formatEpisodeCode(1, 3)).toBe('S01E03');
  });

  it('keeps two-digit numbers unpadded', () => {
    expect(formatEpisodeCode(12, 24)).toBe('S12E24');
  });

  it('renders the specials season (0) as S00', () => {
    expect(formatEpisodeCode(0, 1)).toBe('S00E01');
  });
});
