import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { useFirstVisit } from '../../../src/features/home/use-first-visit.js';

describe('useFirstVisit', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('is a first visit when the flag is absent', () => {
    const { result } = renderHook(() => useFirstVisit());
    expect(result.current.isFirstVisit).toBe(true);
  });

  it('is not a first visit once dismissed, and persists the flag', () => {
    const { result } = renderHook(() => useFirstVisit());

    act(() => result.current.dismiss());

    expect(result.current.isFirstVisit).toBe(false);
    expect(localStorage.getItem('arcatv:welcome-seen')).toBe('1');
    // A fresh mount now reads the persisted flag.
    const { result: second } = renderHook(() => useFirstVisit());
    expect(second.current.isFirstVisit).toBe(false);
  });
});
