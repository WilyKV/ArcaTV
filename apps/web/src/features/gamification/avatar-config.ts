/**
 * Buildable avatar — a small, offline "construis ton avatar" system. An avatar
 * is a background gradient + a face emoji, wrapped in a frame that upgrades
 * automatically with the user's level (a gamification reward you cannot pick,
 * only earn). All options are pure data so the picker, the renderer and the
 * tests share one source of truth; the chosen config is persisted per user
 * (avatar-local-store.ts).
 */

export interface AvatarBackground {
  readonly id: string;
  /** Tailwind gradient classes for the disc. */
  readonly className: string;
}

/** The first/fallback background — a concrete object so fallbacks never index-out to `undefined`. */
export const DEFAULT_BACKGROUND: AvatarBackground = { id: 'sky', className: 'bg-gradient-to-br from-sky-400 to-sky-700' };

export const AVATAR_BACKGROUNDS: readonly AvatarBackground[] = [
  DEFAULT_BACKGROUND,
  { id: 'emerald', className: 'bg-gradient-to-br from-emerald-400 to-emerald-700' },
  { id: 'amber', className: 'bg-gradient-to-br from-amber-400 to-orange-600' },
  { id: 'rose', className: 'bg-gradient-to-br from-rose-400 to-rose-700' },
  { id: 'violet', className: 'bg-gradient-to-br from-violet-400 to-violet-700' },
  { id: 'slate', className: 'bg-gradient-to-br from-slate-500 to-slate-800' },
];

export const DEFAULT_FACE = '🎬';

export const AVATAR_FACES: readonly string[] = [DEFAULT_FACE, '🍿', '📺', '⭐', '🎭', '👾', '🚀', '🦉', '🐙', '🎧'];

export interface AvatarConfig {
  readonly background: string;
  readonly face: string;
}

export const DEFAULT_AVATAR: AvatarConfig = { background: DEFAULT_BACKGROUND.id, face: DEFAULT_FACE };

export interface AvatarFrame {
  readonly id: 'none' | 'bronze' | 'silver' | 'gold' | 'diamond';
  /** Minimum level to earn this frame. */
  readonly minLevel: number;
  /** Tailwind ring classes applied around the avatar disc. */
  readonly ringClassName: string;
}

/** The base/fallback frame (unlocked from level 1). */
export const DEFAULT_FRAME: AvatarFrame = { id: 'none', minLevel: 1, ringClassName: 'ring-2 ring-slate-700' };

/** Frame tiers, ascending by the level they unlock at. */
export const AVATAR_FRAMES: readonly AvatarFrame[] = [
  DEFAULT_FRAME,
  { id: 'bronze', minLevel: 3, ringClassName: 'ring-2 ring-amber-700' },
  { id: 'silver', minLevel: 5, ringClassName: 'ring-2 ring-slate-300' },
  { id: 'gold', minLevel: 10, ringClassName: 'ring-4 ring-amber-400' },
  { id: 'diamond', minLevel: 25, ringClassName: 'ring-4 ring-cyan-300' },
];

/** The best frame the given level has unlocked (always at least 'none'). */
export function frameForLevel(level: number): AvatarFrame {
  let earned = DEFAULT_FRAME;
  for (const frame of AVATAR_FRAMES) {
    if (level >= frame.minLevel) earned = frame;
  }
  return earned;
}

/** Resolve a (possibly partial/unknown) stored config to concrete option objects. */
export function resolveAvatar(config: AvatarConfig): { background: AvatarBackground; face: string } {
  const background = AVATAR_BACKGROUNDS.find((b) => b.id === config.background) ?? DEFAULT_BACKGROUND;
  const face = AVATAR_FACES.includes(config.face) ? config.face : DEFAULT_FACE;
  return { background, face };
}
