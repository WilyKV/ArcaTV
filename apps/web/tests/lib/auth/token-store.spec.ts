import { beforeEach, describe, expect, it, vi } from 'vitest';

import { tokenStore } from '../../../src/lib/auth/token-store.js';

describe('tokenStore', () => {
  beforeEach(() => {
    tokenStore.clear();
  });

  describe('get', () => {
    it('should start with a null token', () => {
      expect(tokenStore.get()).toBeNull();
    });

    it('should return the token previously set', () => {
      tokenStore.set('abc123');

      expect(tokenStore.get()).toBe('abc123');
    });

    it('should return the latest token after being overwritten', () => {
      tokenStore.set('first');
      tokenStore.set('second');

      expect(tokenStore.get()).toBe('second');
    });
  });

  describe('set', () => {
    it('should allow setting the token back to null', () => {
      tokenStore.set('abc123');

      tokenStore.set(null);

      expect(tokenStore.get()).toBeNull();
    });

    it('should notify subscribers when called', () => {
      const callback = vi.fn();
      const unsubscribe = tokenStore.subscribe(callback);

      tokenStore.set('new-token');

      expect(callback).toHaveBeenCalledTimes(1);
      unsubscribe();
    });
  });

  describe('clear', () => {
    it('should reset the token to null', () => {
      tokenStore.set('abc123');

      tokenStore.clear();

      expect(tokenStore.get()).toBeNull();
    });

    it('should notify subscribers when called', () => {
      tokenStore.set('abc123');
      const callback = vi.fn();
      const unsubscribe = tokenStore.subscribe(callback);

      tokenStore.clear();

      expect(callback).toHaveBeenCalledTimes(1);
      unsubscribe();
    });
  });

  describe('subscribe', () => {
    it('should notify every subscribed callback', () => {
      const first = vi.fn();
      const second = vi.fn();
      const unsubscribeFirst = tokenStore.subscribe(first);
      const unsubscribeSecond = tokenStore.subscribe(second);

      tokenStore.set('token');

      expect(first).toHaveBeenCalledTimes(1);
      expect(second).toHaveBeenCalledTimes(1);
      unsubscribeFirst();
      unsubscribeSecond();
    });

    it('should return an unsubscribe function', () => {
      const unsubscribe = tokenStore.subscribe(() => {});

      expect(typeof unsubscribe).toBe('function');
      unsubscribe();
    });

    it('should stop notifying a callback once it has unsubscribed', () => {
      const callback = vi.fn();
      const unsubscribe = tokenStore.subscribe(callback);

      unsubscribe();
      tokenStore.set('token');

      expect(callback).not.toHaveBeenCalled();
    });
  });
});
