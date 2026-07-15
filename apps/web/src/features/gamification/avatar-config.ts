/**
 * Image-based avatar system (no external library). An avatar is simply an image
 * `src` (a data-URI or URL). The user picks one from a catalog made of:
 *   - built-in DEFAULT avatars, generated here as small SVG data-URIs
 *     (coloured tile + emoji) so there's always something to choose, and
 *   - admin-managed avatars fetched from the backend catalog (characters the
 *     admin uploads over time — see features/admin + GET /avatars).
 * The chosen `src` is stored directly in the config so rendering never needs a
 * lookup. The frame ring is a gamification reward that upgrades with the level.
 */

export interface AvatarConfig {
  /** The chosen avatar image (data-URI or URL). */
  readonly src: string;
}

export interface DefaultAvatar {
  readonly id: string;
  readonly bg: string; // hex without '#'
  readonly emoji: string;
}

/** Built-in starter avatars — colourful tiles the user can pick out of the box. */
export const DEFAULT_AVATARS: readonly DefaultAvatar[] = [
  { id: 'clap', bg: '0284c7', emoji: '🎬' },
  { id: 'popcorn', bg: 'd97706', emoji: '🍿' },
  { id: 'tv', bg: '7c3aed', emoji: '📺' },
  { id: 'star', bg: '059669', emoji: '⭐' },
  { id: 'mask', bg: 'e11d48', emoji: '🎭' },
  { id: 'alien', bg: '0f766e', emoji: '👾' },
  { id: 'rocket', bg: '2563eb', emoji: '🚀' },
  { id: 'owl', bg: '9333ea', emoji: '🦉' },
  { id: 'cat', bg: 'db2777', emoji: '🐱' },
  { id: 'ghost', bg: '475569', emoji: '👻' },
  { id: 'robot', bg: '0891b2', emoji: '🤖' },
  { id: 'crown', bg: 'ca8a04', emoji: '👑' },
];

/** Render a default avatar (coloured tile + emoji) to an inline SVG data-URI. */
export function defaultAvatarSrc(avatar: DefaultAvatar): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" rx="20" fill="#${avatar.bg}"/><text x="48" y="50" font-size="52" dominant-baseline="central" text-anchor="middle">${avatar.emoji}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const FIRST_DEFAULT = DEFAULT_AVATARS[0] as DefaultAvatar;

export const DEFAULT_AVATAR: AvatarConfig = { src: defaultAvatarSrc(FIRST_DEFAULT) };

export interface AvatarFrame {
  readonly id: 'none' | 'bronze' | 'silver' | 'gold' | 'diamond';
  readonly minLevel: number;
  readonly ringClassName: string;
}

export const DEFAULT_FRAME: AvatarFrame = { id: 'none', minLevel: 1, ringClassName: 'ring-2 ring-slate-700' };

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
