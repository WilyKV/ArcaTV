/**
 * Per-media-type accent colours, so a card / chip signals "show vs movie" at a
 * glance (a coloured band + a tinted type chip). Series = sky (brand primary),
 * films = amber (brand accent). Keyed by the lower-case wire media type.
 */
export interface MediaAccent {
  /** Solid colour for the card's top band. */
  readonly band: string;
  /** Tinted pill used for the type chip. */
  readonly chip: string;
}

export const MEDIA_ACCENT: Readonly<Record<'show' | 'movie', MediaAccent>> = {
  show: { band: 'bg-sky-500', chip: 'border border-sky-500/40 bg-sky-500/15 text-sky-300' },
  movie: { band: 'bg-amber-500', chip: 'border border-amber-500/40 bg-amber-500/15 text-amber-300' },
};

export function mediaAccent(mediaType: 'show' | 'movie'): MediaAccent {
  return MEDIA_ACCENT[mediaType];
}
