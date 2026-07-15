import type { JSX } from 'react';

import { frameForLevel, resolveAvatar, type AvatarConfig } from './avatar-config.js';

export interface AvatarProps {
  readonly config: AvatarConfig;
  readonly level: number;
  readonly size?: number;
  readonly label?: string;
}

/**
 * Renders the buildable avatar: a gradient disc with the chosen face emoji,
 * wrapped in the frame the user's level has unlocked. Purely presentational.
 */
export function Avatar({ config, level, size = 64, label }: AvatarProps): JSX.Element {
  const { background, face } = resolveAvatar(config);
  const frame = frameForLevel(level);
  return (
    <div
      role="img"
      aria-label={label ?? face}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.5) }}
      className={`flex shrink-0 items-center justify-center rounded-full ${background.className} ${frame.ringClassName} ring-offset-2 ring-offset-slate-900`}
    >
      <span aria-hidden="true">{face}</span>
    </div>
  );
}
