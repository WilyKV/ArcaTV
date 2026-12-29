import type { JSX } from 'react';

interface MarathonCoverProps {
  readonly image?: string | null | undefined;
  readonly className?: string;
  readonly lazy?: boolean;
}

export function MarathonCover({ image, className = '', lazy = false }: MarathonCoverProps): JSX.Element {
  return (
    <div className={'aspect-video overflow-hidden bg-linear-to-br from-sky-950 via-slate-900 to-indigo-950 ' + className}>
      {image ? (
        <img src={image} alt="" width={960} height={540} loading={lazy ? 'lazy' : 'eager'} decoding="async" className="h-full w-full object-cover" />
      ) : (
        <div aria-hidden="true" className="grid h-full place-items-center text-3xl opacity-70">🎬</div>
      )}
    </div>
  );
}
