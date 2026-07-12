import type { JSX } from 'react';
import { useId } from 'react';

export interface LogoProps {
  readonly showWordmark?: boolean;
  readonly size?: number;
  readonly className?: string | undefined;
}

/**
 * ArcaTV brand mark: a vault/arch shape (the "arca") holding a play
 * triangle (the "TV"). Renders as an accessible image when shown alone
 * (`role="img"` + `aria-label="ArcaTV"`); when `showWordmark` is true the
 * adjacent visible text carries the name instead, so the symbol is hidden
 * from assistive tech to avoid announcing it twice.
 */
export function Logo({ showWordmark = false, size = 32, className }: LogoProps): JSX.Element {
  const gradientId = useId();

  return (
    <span className={`inline-flex items-center gap-2 ${className ?? ''}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 512 512"
        {...(showWordmark
          ? { 'aria-hidden': true }
          : { role: 'img', 'aria-label': 'ArcaTV' })}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#0EA5E9" />
            <stop offset="1" stopColor="#0369A1" />
          </linearGradient>
        </defs>
        <rect width="512" height="512" rx="96" fill={`url(#${gradientId})`} />
        <path d="M144 368 V240 A112 112 0 0 1 368 240 V368 Z" fill="#F8FAFC" />
        <path d="M216 168 L216 312 L320 240 Z" fill="#F59E0B" />
      </svg>
      {showWordmark && <span className="text-lg font-semibold tracking-tight text-slate-100">ArcaTV</span>}
    </span>
  );
}
