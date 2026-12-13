import type { JSX } from 'react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { BlindTestRound } from '@arcatv/shared';

import { Spinner } from '../../../components/ui/Spinner.js';
import { useRoundAudio } from '../hooks/use-round-audio.js';
import { BlurPoster } from './BlurPoster.js';

export interface AudioPromptProps {
  readonly round: BlindTestRound;
  readonly fractionRemaining: number;
  readonly revealed: boolean;
  readonly maxBlurPx: number;
}

/** A simple animated equalizer shown while the clip plays. */
function Equalizer({ playing }: { readonly playing: boolean }): JSX.Element {
  return (
    <div className="flex h-16 items-end gap-1.5" aria-hidden="true">
      {[0, 1, 2, 3, 4].map((bar) => (
        <span
          key={bar}
          className={`w-2 rounded-full bg-sky-400 ${playing ? 'animate-pulse' : ''}`}
          style={{ height: playing ? `${String(30 + ((bar * 37) % 60))}%` : '20%', animationDelay: `${String(bar * 120)}ms` }}
        />
      ))}
    </div>
  );
}

/**
 * An audio round: plays a 30s soundtrack/theme extract; the player guesses the
 * title from the music alone. Attempts autoplay (allowed in the click-driven
 * flow); if the browser blocks it, a play button is shown. Falls back to a
 * blurred poster when no preview exists for the title, so an audio-less title is
 * still playable. On reveal it shows the poster + the matched track.
 */
export function AudioPrompt({ round, fractionRemaining, revealed, maxBlurPx }: AudioPromptProps): JSX.Element {
  const { t } = useTranslation();
  const { data, isPending, isError } = useRoundAudio(round);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);

  const previewUrl = data?.previewUrl ?? null;

  // Attempt autoplay once the preview URL is known; ignore a blocked-autoplay
  // rejection (the visible play button covers that case).
  useEffect(() => {
    const element = audioRef.current;
    if (element === null || previewUrl === null) return;
    element.play().then(
      () => setPlaying(true),
      () => setPlaying(false),
    );
  }, [previewUrl]);

  // Stop playback the moment the round is revealed/unmounted.
  useEffect(() => {
    if (!revealed) return;
    const element = audioRef.current;
    if (element !== null) {
      element.pause();
    }
    setPlaying(false);
  }, [revealed]);

  if (isPending) {
    return (
      <div className="flex aspect-[2/3] w-full items-center justify-center rounded-xl bg-slate-900">
        <Spinner />
      </div>
    );
  }

  if (isError || previewUrl === null) {
    // No extract → the round degrades to a blurred-poster round.
    return <BlurPoster posterPath={round.posterPath} maxBlurPx={maxBlurPx} fractionRemaining={fractionRemaining} revealed={revealed} alt={round.title} />;
  }

  if (revealed) {
    return (
      <div className="flex flex-col gap-3">
        <BlurPoster posterPath={round.posterPath} maxBlurPx={maxBlurPx} fractionRemaining={0} revealed alt={round.title} />
        {data?.trackName !== null && data?.trackName !== undefined && (
          <p className="text-center text-xs text-slate-400">🎵 {data.trackName}{data.artistName !== null ? ` — ${data.artistName}` : ''}</p>
        )}
      </div>
    );
  }

  function togglePlay(): void {
    const element = audioRef.current;
    if (element === null) return;
    if (element.paused) {
      void element.play().then(
        () => setPlaying(true),
        () => setPlaying(false),
      );
    } else {
      element.pause();
      setPlaying(false);
    }
  }

  return (
    <div className="flex aspect-[2/3] w-full flex-col items-center justify-center gap-6 rounded-xl border border-slate-800 bg-gradient-to-b from-slate-900 to-slate-950">
      <span className="text-5xl" aria-hidden="true">
        🎧
      </span>
      <Equalizer playing={playing} />
      <button
        type="button"
        onClick={togglePlay}
        className="rounded-full border border-slate-600 bg-slate-800 px-5 py-2 text-sm font-semibold text-slate-100 hover:border-sky-500"
      >
        {playing ? t('blindTest.player.pause') : t('blindTest.player.play')}
      </button>
      {/* eslint-disable-next-line jsx-a11y/media-has-caption -- a soundtrack clip has no captions to provide */}
      <audio ref={audioRef} src={previewUrl} preload="auto" onEnded={() => setPlaying(false)} />
    </div>
  );
}
