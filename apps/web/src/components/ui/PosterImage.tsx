import type { JSX } from 'react';

import { posterUrl } from '../../lib/media/poster.js';

export interface PosterImageProps {
  readonly posterPath: string | null;
  readonly alt: string;
}

/**
 * Renders the TMDB poster as an `<img>` when available, or an accessible
 * placeholder (`role="img"` + `aria-label`) when there is no poster path —
 * never a broken image icon.
 */
export function PosterImage({ posterPath, alt }: PosterImageProps): JSX.Element {
  const src = posterUrl(posterPath);

  if (src === null) {
    return (
      <div
        role="img"
        aria-label={alt}
        className="flex aspect-[2/3] w-full items-center justify-center rounded-md bg-slate-800 text-xs text-slate-500"
      >
        <span aria-hidden="true">🎬</span>
      </div>
    );
  }

  return <img src={src} alt={alt} className="aspect-[2/3] w-full rounded-md object-cover" />;
}
