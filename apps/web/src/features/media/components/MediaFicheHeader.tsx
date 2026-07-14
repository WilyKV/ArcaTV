import type { JSX, ReactNode } from 'react';

import { PosterImage } from '../../../components/ui/PosterImage.js';
import { posterUrl } from '../../../lib/media/poster.js';

export interface MediaFicheHeaderProps {
  readonly posterPath: string | null;
  readonly title: string;
  readonly year: string | null;
  /** Action bar, description, rating, list/library controls — rendered under the title. */
  readonly children?: ReactNode;
}

/**
 * Immersive fiche hero shared by the movie and show pages. Behind the poster +
 * title it paints the SAME cover, blown up and heavily blurred, under a
 * top-to-bottom gradient that fades into the page background — a streaming-app
 * "hero" look that reads especially well on mobile, where the header bleeds to
 * the screen edges. On desktop it settles into a bordered rounded card.
 *
 * The backdrop is purely decorative (`aria-hidden`, empty alt) — the poster
 * itself carries the accessible image; the blurred layer must not be announced
 * twice. Falls back to no backdrop (just the gradient-free card) when the title
 * has no poster.
 */
export function MediaFicheHeader({ posterPath, title, year, children }: MediaFicheHeaderProps): JSX.Element {
  const backdropSrc = posterUrl(posterPath, 'w780');

  return (
    <header className="relative -mx-6 -mt-8 overflow-hidden sm:mx-0 sm:mt-0 sm:rounded-2xl sm:border sm:border-slate-800/80">
      {backdropSrc !== null && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          <img src={backdropSrc} alt="" className="h-full w-full scale-125 object-cover opacity-40 blur-2xl" />
          <div className="absolute inset-0 bg-gradient-to-b from-slate-950/30 via-slate-950/75 to-slate-950" />
        </div>
      )}

      <div className="relative flex flex-col gap-6 px-6 pb-6 pt-10 sm:flex-row sm:p-6 sm:pt-6">
        <div className="w-40 shrink-0 self-center sm:w-48 sm:self-start">
          <div className="overflow-hidden rounded-lg shadow-2xl shadow-black/60 ring-1 ring-white/10">
            <PosterImage posterPath={posterPath} alt={title} />
          </div>
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <h1 className="min-w-0 break-words text-2xl font-semibold text-slate-50 drop-shadow-sm">{title}</h1>
          {year !== null && <span className="text-sm font-medium text-slate-300">{year}</span>}
          {children}
        </div>
      </div>
    </header>
  );
}
