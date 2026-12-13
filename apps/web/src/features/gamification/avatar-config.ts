/**
 * Buildable character-avatar system, powered by the vendored `avataaars` SVG
 * library (see ./avataaars). An avatar is no longer an image `src` but a small
 * set of choices (hair, eyes, clothes, colours, …) that the library turns into
 * an SVG on the fly. The choices are stored as plain strings so the config is
 * trivially serialisable (localStorage) and validatable.
 *
 * This module is the single source of truth for:
 *   - the `AvatarConfig` shape,
 *   - the catalog of pickable values per category (what the builder shows),
 *   - the default + random configs,
 *   - `sanitizeAvatarConfig()` used when reading untrusted/legacy stored data.
 *
 * The level-based frame ring (a gamification reward) is kept from the previous
 * system, unchanged.
 */

/** A character avatar, described by the avataaars option values. */
export interface AvatarConfig {
  readonly topType: string;
  readonly accessoriesType: string;
  readonly hairColor: string;
  readonly facialHairType: string;
  readonly facialHairColor: string;
  readonly clotheType: string;
  readonly clotheColor: string;
  readonly graphicType: string;
  readonly eyeType: string;
  readonly eyebrowType: string;
  readonly mouthType: string;
  readonly skinColor: string;
  readonly noseType: string;
}

/** Hex swatches shared by hair / facial-hair colour pickers. */
export const HAIR_COLORS: Readonly<Record<string, string>> = {
  Auburn: '#A55728',
  Black: '#2C1B18',
  Blonde: '#B58143',
  BlondeGolden: '#D6B370',
  Brown: '#724133',
  BrownDark: '#4A312C',
  PastelPink: '#F59797',
  Blue: '#000FDB',
  Platinum: '#ECDCBF',
  Red: '#C93305',
  SilverGray: '#E8E1E1',
};

/** Hex swatches for clothing colour. */
export const CLOTHE_COLORS: Readonly<Record<string, string>> = {
  Black: '#262E33',
  Blue01: '#65C9FF',
  Blue02: '#5199E4',
  Blue03: '#25557C',
  Gray01: '#E6E6E6',
  Gray02: '#929598',
  Heather: '#3C4F5C',
  PastelBlue: '#B1E2FF',
  PastelGreen: '#A7FFC4',
  PastelOrange: '#FFDEB5',
  PastelRed: '#FFAFB9',
  PastelYellow: '#FFFFB1',
  Pink: '#FF488E',
  Red: '#FF5C5C',
  White: '#FFFFFF',
};

/** Hex swatches for skin tone. */
export const SKIN_COLORS: Readonly<Record<string, string>> = {
  Tanned: '#FD9841',
  Yellow: '#F8D25C',
  Pale: '#FFDBB4',
  Light: '#EDB98A',
  Brown: '#D08B5B',
  DarkBrown: '#AE5D29',
  Black: '#614335',
  Olive: '#D49363',
};

/** One editable facet of the avatar shown as a tab in the builder. */
export interface AvatarCategory {
  /** The `AvatarConfig` field this category edits. */
  readonly key: keyof AvatarConfig;
  /** i18n key suffix under `gamification.avatarCategory.*`. */
  readonly labelKey: string;
  /** Emoji shown on the category tab. */
  readonly icon: string;
  /** Allowed values (every value is guaranteed wired in the library). */
  readonly values: readonly string[];
  /**
   * For colour categories, a value→hex map so the builder can render swatches
   * instead of full mini-avatars. Absent for shape categories.
   */
  readonly swatches?: Readonly<Record<string, string>>;
}

export const AVATAR_CATEGORIES: readonly AvatarCategory[] = [
  {
    key: 'topType',
    labelKey: 'top',
    icon: '💇',
    values: [
      'NoHair', 'ShortHairShortFlat', 'ShortHairShortRound', 'ShortHairShortWaved',
      'ShortHairShortCurly', 'ShortHairSides', 'ShortHairTheCaesar', 'ShortHairFrizzle',
      'ShortHairDreads01', 'ShortHairDreads02', 'ShortHairShaggyMullet', 'ShortHairShaggy',
      'LongHairStraight', 'LongHairStraight2', 'LongHairBob', 'LongHairCurly', 'LongHairCurvy',
      'LongHairBigHair', 'LongHairBun', 'LongHairMiaWallace', 'LongHairFro', 'LongHairFroBand',
      'LongHairDreads', 'LongHairNotTooLong', 'Hat', 'Hijab', 'Turban',
      'WinterHat1', 'WinterHat2', 'WinterHat3', 'Eyepatch',
    ],
  },
  {
    key: 'hairColor',
    labelKey: 'hairColor',
    icon: '🎨',
    values: Object.keys(HAIR_COLORS),
    swatches: HAIR_COLORS,
  },
  {
    key: 'eyeType',
    labelKey: 'eyes',
    icon: '👁️',
    values: [
      'Default', 'Close', 'Cry', 'Dizzy', 'EyeRoll', 'Happy', 'Hearts',
      'Side', 'Squint', 'Surprised', 'Wink', 'WinkWacky',
    ],
  },
  {
    key: 'eyebrowType',
    labelKey: 'eyebrow',
    icon: '✏️',
    values: [
      'Default', 'DefaultNatural', 'Angry', 'AngryNatural', 'FlatNatural',
      'RaisedExcited', 'RaisedExcitedNatural', 'SadConcerned', 'SadConcernedNatural',
      'UnibrowNatural', 'UpDown', 'UpDownNatural', 'None',
    ],
  },
  {
    key: 'mouthType',
    labelKey: 'mouth',
    icon: '👄',
    values: [
      'Default', 'Smile', 'Twinkle', 'Serious', 'Concerned', 'Disbelief',
      'Eating', 'Grimace', 'Sad', 'ScreamOpen', 'Tongue', 'Vomit',
    ],
  },
  {
    key: 'noseType',
    labelKey: 'nose',
    icon: '👃',
    values: ['Default', 'Pointy', 'Wide', 'SmallRound'],
  },
  {
    key: 'skinColor',
    labelKey: 'skin',
    icon: '🖐️',
    values: Object.keys(SKIN_COLORS),
    swatches: SKIN_COLORS,
  },
  {
    key: 'facialHairType',
    labelKey: 'facialHair',
    icon: '🧔',
    values: ['Blank', 'BeardLight', 'BeardMedium', 'BeardMajestic', 'MoustacheFancy', 'MoustacheMagnum'],
  },
  {
    key: 'facialHairColor',
    labelKey: 'facialHairColor',
    icon: '🎨',
    values: Object.keys(HAIR_COLORS),
    swatches: HAIR_COLORS,
  },
  {
    key: 'clotheType',
    labelKey: 'clothe',
    icon: '👕',
    values: [
      'ShirtCrewNeck', 'ShirtScoopNeck', 'ShirtVNeck', 'Hoodie', 'CollarSweater',
      'BlazerShirt', 'BlazerSweater', 'GraphicShirt', 'Overall',
    ],
  },
  {
    key: 'clotheColor',
    labelKey: 'clotheColor',
    icon: '🎨',
    values: Object.keys(CLOTHE_COLORS),
    swatches: CLOTHE_COLORS,
  },
  {
    key: 'graphicType',
    labelKey: 'graphic',
    icon: '🖼️',
    values: [
      'Bat', 'Cumbia', 'Deer', 'Diamond', 'Hola', 'Selena',
      'Pizza', 'Resist', 'Bear', 'Skull', 'SkullOutline',
    ],
  },
  {
    key: 'accessoriesType',
    labelKey: 'accessories',
    icon: '👓',
    values: ['Blank', 'Round', 'RoundStraight', 'Wayfarers', 'Sunglasses', 'Prescription01', 'Prescription02', 'Kurt'],
  },
];

/** The out-of-the-box avatar (also the fallback for invalid/legacy data). */
export const DEFAULT_AVATAR: AvatarConfig = {
  topType: 'ShortHairShortWaved',
  accessoriesType: 'Blank',
  hairColor: 'BrownDark',
  facialHairType: 'Blank',
  facialHairColor: 'BrownDark',
  clotheType: 'ShirtCrewNeck',
  clotheColor: 'Blue03',
  graphicType: 'Bat',
  eyeType: 'Default',
  eyebrowType: 'Default',
  mouthType: 'Smile',
  skinColor: 'Light',
  noseType: 'Default',
};

function pickRandom(values: readonly string[], fallback: string): string {
  if (values.length === 0) return fallback;
  const index = Math.floor(Math.random() * values.length);
  return values[index] ?? fallback;
}

/** A fully random—but always valid—avatar, used by the "🎲 Aléatoire" button. */
export function randomAvatarConfig(): AvatarConfig {
  const next: Record<string, string> = { ...DEFAULT_AVATAR };
  for (const category of AVATAR_CATEGORIES) {
    next[category.key] = pickRandom(category.values, DEFAULT_AVATAR[category.key]);
  }
  return next as unknown as AvatarConfig;
}

/**
 * Coerces arbitrary/legacy stored data into a valid `AvatarConfig`: every field
 * must be one of the catalog's allowed values, otherwise it falls back to the
 * default. This also transparently discards the previous image-based config
 * shape (`{ src }`).
 */
export function sanitizeAvatarConfig(input: unknown): AvatarConfig {
  if (typeof input !== 'object' || input === null) return DEFAULT_AVATAR;
  const record = input as Record<string, unknown>;
  const next: Record<string, string> = { ...DEFAULT_AVATAR };
  for (const category of AVATAR_CATEGORIES) {
    const raw = record[category.key];
    if (typeof raw === 'string' && category.values.includes(raw)) {
      next[category.key] = raw;
    }
  }
  return next as unknown as AvatarConfig;
}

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
