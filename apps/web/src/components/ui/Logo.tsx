import type { JSX } from 'react';
import { useId } from 'react';

export interface LogoProps {
  readonly showWordmark?: boolean;
  readonly size?: number;
  readonly className?: string | undefined;
}

/**
 * ArcaTV brand mark: the "A" monogram whose counter is a play triangle — the
 * "arca" read at once as a play button. Two white strokes form the A over the
 * sky gradient tile; a bold amber play triangle sits in the middle. Renders as
 * an accessible image when shown alone (`role="img"` + `aria-label="ArcaTV"`);
 * when `showWordmark` is true the adjacent visible text carries the name
 * instead, so the symbol is hidden from assistive tech to avoid announcing it
 * twice.
 */
export function Logo({ showWordmark = false, size = 32, className }: LogoProps): JSX.Element {
  const gradientId = useId();

  return (
    <span className={`inline-flex items-center gap-2 ${className ?? ''}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 96 96"
        {...(showWordmark ? { 'aria-hidden': true } : { role: 'img', 'aria-label': 'ArcaTV' })}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#38BDF8" />
            <stop offset="1" stopColor="#0369A1" />
          </linearGradient>
        </defs>
        <rect width="96" height="96" rx="22" fill={`url(#${gradientId})`} />
        <path d="M48 20 L27 76" fill="none" stroke="#F8FAFC" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M48 20 L69 76" fill="none" stroke="#F8FAFC" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M40 38 L40 68 L67 53 Z" fill="#F59E0B" stroke="#F8FAFC" strokeWidth="2.5" strokeLinejoin="round" />
      </svg>
      {showWordmark && <span className="text-lg font-semibold tracking-tight text-slate-100">ArcaTV</span>}
    </span>
  );
}
