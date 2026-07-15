import { useMemo, type JSX } from 'react';

import { buildAvatarDataUri, frameForLevel, type AvatarConfig } from './avatar-config.js';

export interface AvatarProps {
  readonly config: AvatarConfig;
  readonly level: number;
  readonly size?: number;
  readonly label?: string;
}

/**
 * Renders the DiceBear avatar (as a data-URI SVG image) wrapped in the frame
 * the user's level has unlocked. Purely presentational; the avatar image is
 * memoized on its config so it only re-renders when the choice changes.
 */
export function Avatar({ config, level, size = 64, label }: AvatarProps): JSX.Element {
  const uri = useMemo(() => buildAvatarDataUri(config), [config]);
  const frame = frameForLevel(level);
  return (
    <img
      src={uri}
      alt={label ?? ''}
      width={size}
      height={size}
      style={{ width: size, height: size }}
      className={`shrink-0 rounded-full bg-slate-800 ${frame.ringClassName} ring-offset-2 ring-offset-slate-900`}
    />
  );
}
