import { describe, expect, it } from 'vitest';

import { avatarColorClass, initialsFromName } from '../../../src/features/profile/avatar-initials.js';

describe('initialsFromName', () => {
  it('takes the first letter of the first two words', () => {
    expect(initialsFromName('Kevin Nicol')).toBe('KN');
  });

  it('takes the first two letters of a single word', () => {
    expect(initialsFromName('Kevin')).toBe('KE');
  });

  it('ignores extra whitespace between words', () => {
    expect(initialsFromName('  Kevin   Nicol  ')).toBe('KN');
  });

  it('falls back to ? for a blank name', () => {
    expect(initialsFromName('   ')).toBe('?');
  });

  it('upper-cases the initials', () => {
    expect(initialsFromName('ada lovelace')).toBe('AL');
  });
});

describe('avatarColorClass', () => {
  it('is deterministic for a given name', () => {
    expect(avatarColorClass('Kevin Nicol')).toBe(avatarColorClass('Kevin Nicol'));
  });

  it('returns a tailwind bg class from the palette', () => {
    expect(avatarColorClass('Kevin Nicol')).toMatch(/^bg-[a-z]+-600$/);
  });
});
