import { useCallback, useState } from 'react';

const WELCOME_SEEN_KEY = 'arcatv:welcome-seen';

function readSeen(): boolean {
  try {
    return localStorage.getItem(WELCOME_SEEN_KEY) === '1';
  } catch {
    return true; // storage unavailable → don't nag
  }
}

/**
 * Tracks whether the user has seen the welcome/onboarding screen (a per-browser
 * flag in localStorage). `dismiss()` marks it seen so the home page switches
 * from the first-connection welcome to the normal library view.
 */
export function useFirstVisit(): { isFirstVisit: boolean; dismiss: () => void } {
  const [seen, setSeen] = useState<boolean>(readSeen);

  const dismiss = useCallback(() => {
    try {
      localStorage.setItem(WELCOME_SEEN_KEY, '1');
    } catch {
      /* ignore write failures — the flag is a convenience, not critical state */
    }
    setSeen(true);
  }, []);

  return { isFirstVisit: !seen, dismiss };
}
