/**
 * RED phase — PWA install visibility (make "Add to Home Screen" discoverable).
 *
 * Production code under test does not exist yet:
 *   - src/features/pwa/use-install-prompt.ts (useInstallPrompt)
 *
 * Contract under test (per the feature brief handed to Green):
 *   - useInstallPrompt(): { canInstall: boolean; promptInstall: () => Promise<void> }
 *   - On mount, listens on `window` for the browser's `beforeinstallprompt`
 *     event: calls `event.preventDefault()`, stashes the event, flips
 *     `canInstall` to true.
 *   - Listens on `window` for `appinstalled`: resets `canInstall` to false
 *     and forgets the stashed event.
 *   - `promptInstall()`: replays the stashed event's `prompt()`, awaits its
 *     `userChoice`, then forgets the event and resets `canInstall` to
 *     false. With no stashed event it is a safe no-op (never throws).
 *   - Cleans up both listeners on unmount.
 *
 * `beforeinstallprompt` is not part of jsdom's Event registry, so this spec
 * builds a minimal fake matching the local `BeforeInstallPromptEvent`
 * contract (preventDefault/prompt/userChoice) and dispatches it directly on
 * `window`, mirroring how a real browser fires it. State updates triggered
 * from outside React (raw `window.dispatchEvent`) are wrapped in `act` so
 * `result.current` reflects the post-listener render before assertions run.
 */
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useInstallPrompt } from '../../../src/features/pwa/use-install-prompt.js';

interface FakeBeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function createBeforeInstallPromptEvent(
  outcome: 'accepted' | 'dismissed' = 'accepted',
): FakeBeforeInstallPromptEvent {
  const event = new Event('beforeinstallprompt', { cancelable: true }) as FakeBeforeInstallPromptEvent;
  event.prompt = vi.fn().mockResolvedValue(undefined);
  event.userChoice = Promise.resolve({ outcome });
  return event;
}

describe('useInstallPrompt', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should expose canInstall as false before any beforeinstallprompt event fires', () => {
    const { result } = renderHook(() => useInstallPrompt());

    expect(result.current.canInstall).toBe(false);
  });

  it('should call preventDefault on the captured beforeinstallprompt event', () => {
    renderHook(() => useInstallPrompt());
    const event = createBeforeInstallPromptEvent();
    const preventDefaultSpy = vi.spyOn(event, 'preventDefault');

    act(() => {
      window.dispatchEvent(event);
    });

    expect(preventDefaultSpy).toHaveBeenCalledTimes(1);
  });

  it('should flip canInstall to true when beforeinstallprompt fires', () => {
    const { result } = renderHook(() => useInstallPrompt());

    act(() => {
      window.dispatchEvent(createBeforeInstallPromptEvent());
    });

    expect(result.current.canInstall).toBe(true);
  });

  it('should call the captured event prompt() when promptInstall is invoked', async () => {
    const { result } = renderHook(() => useInstallPrompt());
    const event = createBeforeInstallPromptEvent();

    act(() => {
      window.dispatchEvent(event);
    });

    await act(async () => {
      await result.current.promptInstall();
    });

    expect(event.prompt).toHaveBeenCalledTimes(1);
  });

  it('should reset canInstall to false after promptInstall resolves', async () => {
    const { result } = renderHook(() => useInstallPrompt());

    act(() => {
      window.dispatchEvent(createBeforeInstallPromptEvent());
    });
    expect(result.current.canInstall).toBe(true);

    await act(async () => {
      await result.current.promptInstall();
    });

    expect(result.current.canInstall).toBe(false);
  });

  it('should forget the captured event after promptInstall resolves, so a second call is a no-op', async () => {
    const { result } = renderHook(() => useInstallPrompt());
    const event = createBeforeInstallPromptEvent();

    act(() => {
      window.dispatchEvent(event);
    });
    await act(async () => {
      await result.current.promptInstall();
    });

    await act(async () => {
      await result.current.promptInstall();
    });

    expect(event.prompt).toHaveBeenCalledTimes(1);
  });

  it('should be a safe no-op when promptInstall is called without any captured event', async () => {
    const { result } = renderHook(() => useInstallPrompt());

    await expect(
      act(async () => {
        await result.current.promptInstall();
      }),
    ).resolves.not.toThrow();
    expect(result.current.canInstall).toBe(false);
  });

  it('should reset canInstall to false when appinstalled fires', () => {
    const { result } = renderHook(() => useInstallPrompt());

    act(() => {
      window.dispatchEvent(createBeforeInstallPromptEvent());
    });
    expect(result.current.canInstall).toBe(true);

    act(() => {
      window.dispatchEvent(new Event('appinstalled'));
    });

    expect(result.current.canInstall).toBe(false);
  });

  it('should forget the captured event when appinstalled fires, so promptInstall becomes a no-op', async () => {
    const { result } = renderHook(() => useInstallPrompt());
    const event = createBeforeInstallPromptEvent();

    act(() => {
      window.dispatchEvent(event);
    });
    act(() => {
      window.dispatchEvent(new Event('appinstalled'));
    });

    await act(async () => {
      await result.current.promptInstall();
    });

    expect(event.prompt).not.toHaveBeenCalled();
  });

  it('should register beforeinstallprompt and appinstalled listeners on window at mount', () => {
    const addEventListenerSpy = vi.spyOn(window, 'addEventListener');

    renderHook(() => useInstallPrompt());

    const registeredEvents = addEventListenerSpy.mock.calls.map(([type]) => type);
    expect(registeredEvents).toEqual(expect.arrayContaining(['beforeinstallprompt', 'appinstalled']));
  });

  it('should remove both listeners from window on unmount', () => {
    const addEventListenerSpy = vi.spyOn(window, 'addEventListener');
    const removeEventListenerSpy = vi.spyOn(window, 'removeEventListener');

    const { unmount } = renderHook(() => useInstallPrompt());
    const addedBeforeInstall = addEventListenerSpy.mock.calls.find(([type]) => type === 'beforeinstallprompt');
    const addedAppInstalled = addEventListenerSpy.mock.calls.find(([type]) => type === 'appinstalled');

    unmount();

    expect(removeEventListenerSpy).toHaveBeenCalledWith('beforeinstallprompt', addedBeforeInstall?.[1]);
    expect(removeEventListenerSpy).toHaveBeenCalledWith('appinstalled', addedAppInstalled?.[1]);
  });

  it('should no longer react to beforeinstallprompt fired after unmount', () => {
    const { result, unmount } = renderHook(() => useInstallPrompt());

    unmount();

    expect(() => {
      window.dispatchEvent(createBeforeInstallPromptEvent());
    }).not.toThrow();
    // The listener was removed on unmount, so no re-render happens and the
    // last rendered value (false) is never flipped.
    expect(result.current.canInstall).toBe(false);
  });
});
