import type { JSX } from 'react';

import { AvataaarsAvatar } from './AvataaarsAvatar.js';
import { frameForLevel, type AvatarConfig } from './avatar-config.js';

export interface AvatarProps {
  readonly config: AvatarConfig;
  readonly level: number;
  readonly size?: number;
  readonly label?: string;
}

/**
 * Renders the user's character avatar (built with the vendored avataaars
 * library) wrapped in the frame ring their level has unlocked. Purely
 * presentational — the look is fully described by `config`.
 */
export function Avatar({ config, level, size = 64, label }: AvatarProps): JSX.Element {
  const frame = frameForLevel(level);
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-sky-200 ${frame.ringClassName} ring-offset-2 ring-offset-slate-900`}
      style={{ width: size, height: size }}
      role="img"
      aria-label={label ?? ''}
    >
      <AvataaarsAvatar config={config} size={size} />
    </span>
  );
}
