import type { JSX } from 'react';

export interface ErrorBannerProps {
  readonly message?: string | undefined;
}

/**
 * Page-level error banner. Renders nothing when there is no message, so
 * callers can pass a possibly-undefined error straight through without an
 * extra conditional.
 */
export function ErrorBanner({ message }: ErrorBannerProps): JSX.Element | null {
  if (message === undefined) {
    return null;
  }

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="rounded-md border border-red-800 bg-red-950/60 px-3 py-2 text-sm text-red-300"
    >
      {message}
    </div>
  );
}
