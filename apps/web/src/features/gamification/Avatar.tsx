import type { JSX } from 'react';

import { frameForLevel, type AvatarConfig } from './avatar-config.js';

export interface AvatarProps {
  readonly config: AvatarConfig;
  readonly level: number;
  readonly size?: number;
  readonly label?: string;
}

/**
 * Renders the chosen avatar image wrapped in the frame the user's level has
 * unlocked. Purely presentational — the image `src` (default SVG data-URI or an
 * admin-uploaded image) is stored directly in the config.
 */
export function Avatar({ config, level, size = 64, label }: AvatarProps): JSX.Element {
  const frame = frameForLevel(level);
  return (
    <img
      src={config.src}
      alt={label ?? ''}
      width={size}
      height={size}
      style={{ width: size, height: size }}
      className={`shrink-0 rounded-full bg-slate-800 object-cover ${frame.ringClassName} ring-offset-2 ring-offset-slate-900`}
    />
  );
}
