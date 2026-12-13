import type { JSX } from 'react';

export interface LogoProps {
  readonly showWordmark?: boolean;
  readonly size?: number;
  readonly className?: string | undefined;
}

export function Logo({ showWordmark = false, size = 32, className }: LogoProps): JSX.Element {
  return (
    <span className={`inline-flex items-center gap-2 ${className ?? ''}`}>
      <img
        src="/icons/arca-originel-v1.svg"
        alt={showWordmark ? '' : 'ArcaTV'}
        width={size}
        height={size}
        className="shrink-0"
      />
      {showWordmark && <span className="text-lg font-semibold tracking-tight text-slate-100">ArcaTV</span>}
    </span>
  );
}
