import { useCallback, useEffect, useRef, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  preventDefault(): void;
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface UseInstallPromptResult {
  canInstall: boolean;
  promptInstall: () => Promise<void>;
}

/**
 * Captures the browser's `beforeinstallprompt` event so the app can offer
 * an explicit "install" affordance, and replays it on demand via
 * `promptInstall`. Resets when the app gets installed (`appinstalled`).
 */
export function useInstallPrompt(): UseInstallPromptResult {
  const [canInstall, setCanInstall] = useState(false);
  const deferredEventRef = useRef<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    function onBeforeInstallPrompt(event: Event): void {
      const installEvent = event as BeforeInstallPromptEvent;
      installEvent.preventDefault();
      deferredEventRef.current = installEvent;
      setCanInstall(true);
    }

    function onAppInstalled(): void {
      deferredEventRef.current = null;
      setCanInstall(false);
    }

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  const promptInstall = useCallback(async () => {
    const installEvent = deferredEventRef.current;
    if (installEvent === null) {
      return;
    }
    await installEvent.prompt();
    await installEvent.userChoice;
    deferredEventRef.current = null;
    setCanInstall(false);
  }, []);

  return { canInstall, promptInstall };
}
