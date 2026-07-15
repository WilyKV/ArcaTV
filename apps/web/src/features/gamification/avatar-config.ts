import {
  adventurer,
  avataaars,
  bigSmile,
  bottts,
  funEmoji,
  lorelei,
  micah,
  notionists,
  thumbs,
} from '@dicebear/collection';
import { createAvatar, type Style } from '@dicebear/core';

/**
 * Buildable avatar powered by DiceBear (a rich, highly-customizable SVG avatar
 * engine): the user picks an art STYLE, a BACKGROUND color, and rolls a SEED
 * (each seed yields a completely different face/character within the style).
 * The chosen config is persisted per user (avatar-local-store.ts) and rendered
 * deterministically — no server round-trip, works offline. The frame ring is a
 * gamification reward that upgrades automatically with the level.
 */

export interface AvatarStyleOption {
  readonly id: string;
  // DiceBear style objects have per-style option generics; `Style<Record<string, unknown>>`
  // is the common shape `createAvatar` accepts across all of them.
  readonly style: Style<Record<string, unknown>>;
}

/** The default/fallback style — a concrete object so lookups never index-out to `undefined`. */
export const DEFAULT_STYLE_OPTION: AvatarStyleOption = {
  id: 'avataaars',
  style: avataaars,
};

/** The offered DiceBear styles (imported individually so bundlers tree-shake the rest). */
export const AVATAR_STYLES: readonly AvatarStyleOption[] = [
  DEFAULT_STYLE_OPTION,
  { id: 'adventurer', style: adventurer },
  { id: 'big-smile', style: bigSmile },
  { id: 'fun-emoji', style: funEmoji },
  { id: 'bottts', style: bottts },
  { id: 'thumbs', style: thumbs },
  { id: 'micah', style: micah },
  { id: 'notionists', style: notionists },
  { id: 'lorelei', style: lorelei },
];

/** Background colours (hex WITHOUT the leading '#', DiceBear's expected form). */
export const AVATAR_BACKGROUND_COLORS: readonly string[] = [
  '0284c7',
  '059669',
  'd97706',
  'e11d48',
  '7c3aed',
  '0f172a',
  '64748b',
];

export interface AvatarConfig {
  readonly style: string;
  readonly seed: string;
  readonly backgroundColor: string;
}

export const DEFAULT_AVATAR: AvatarConfig = { style: 'avataaars', seed: 'arcatv', backgroundColor: '0284c7' };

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

function resolveStyle(styleId: string): Style<Record<string, unknown>> {
  return (AVATAR_STYLES.find((s) => s.id === styleId) ?? DEFAULT_STYLE_OPTION).style;
}

/** Render the avatar to a `data:` SVG URI usable directly as an <img> src. */
export function buildAvatarDataUri(config: AvatarConfig): string {
  return createAvatar(resolveStyle(config.style), {
    seed: config.seed,
    backgroundColor: [config.backgroundColor],
    radius: 50,
  }).toDataUri();
}
