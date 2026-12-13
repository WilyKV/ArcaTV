import type { JSX } from 'react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { BlindTestPlaylist } from '@arcatv/shared';

import { Button } from '../../components/ui/Button.js';
import { BlindTestPlay } from './BlindTestPlay.js';
import { BlindTestSetup } from './BlindTestSetup.js';
import type { ParsedChallenge } from './blindtest-share.js';

export interface BlindTestPageProps {
  /** A challenge parsed from the URL: an exact "beat my score" duel or shared settings. */
  readonly challenge?: ParsedChallenge | null;
}

interface PlaySession {
  readonly playlist: BlindTestPlaylist;
  readonly playerCount: number;
  /** The challenger's score to beat, when this run is an accepted friend duel. */
  readonly scoreToBeat: number | null;
  /** Bumped on every (re)start so replaying the SAME playlist still remounts the engine. */
  readonly token: number;
}

/** Landing for an accepted friend duel: shows the score to beat, then plays the exact playlist. */
function ChallengeIntro({
  playlist,
  scoreToBeat,
  onAccept,
  onDecline,
}: {
  readonly playlist: BlindTestPlaylist;
  readonly scoreToBeat: number | null;
  readonly onAccept: () => void;
  readonly onDecline: () => void;
}): JSX.Element {
  const { t } = useTranslation();
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-5 py-12 text-center">
      <span className="text-5xl" aria-hidden="true">
        ⚔️
      </span>
      <h1 className="text-2xl font-bold text-slate-50">{t('blindTest.challenge.title')}</h1>
      <p className="text-slate-300">{t('blindTest.challenge.rounds', { count: playlist.rounds.length })}</p>
      {scoreToBeat !== null && (
        <div className="rounded-xl border border-fuchsia-500/40 bg-fuchsia-500/10 px-5 py-3">
          <span className="text-sm text-fuchsia-200">{t('blindTest.challenge.scoreToBeat', { score: scoreToBeat })}</span>
        </div>
      )}
      <Button type="button" onClick={onAccept}>
        ▶ {t('blindTest.setup.acceptChallenge')}
      </Button>
      <button type="button" onClick={onDecline} className="text-xs text-slate-400 hover:text-slate-200 hover:underline">
        {t('blindTest.challenge.decline')}
      </button>
    </div>
  );
}

/**
 * The "/blind-test" rubrique: a small phase machine between the setup screen, an
 * (optional) accepted-challenge intro, and a live run (play → results). Entirely
 * local-first and client-side.
 */
export function BlindTestPage({ challenge = null }: BlindTestPageProps = {}): JSX.Element {
  const [session, setSession] = useState<PlaySession | null>(null);
  // Whether the exact-challenge intro is still showing (before accept/decline).
  const [challengeDismissed, setChallengeDismissed] = useState(false);

  function start(playlist: BlindTestPlaylist, playerCount = 1, scoreToBeat: number | null = null): void {
    const rounds = playlist.rounds.map((round) =>
      round.visualMode === 'audio' ? { ...round, visualMode: 'poster' as const } : round,
    );
    setSession((prev) => ({ playlist: { ...playlist, rounds }, playerCount, scoreToBeat, token: (prev?.token ?? 0) + 1 }));
  }

  if (session !== null) {
    return (
      <BlindTestPlay
        key={session.token}
        playlist={session.playlist}
        playerCount={session.playerCount}
        scoreToBeat={session.scoreToBeat}
        onPlay={(playlist) => start(playlist, session.playerCount, session.scoreToBeat)}
        onExit={() => setSession(null)}
      />
    );
  }

  if (challenge?.kind === 'exact' && !challengeDismissed) {
    return (
      <ChallengeIntro
        playlist={challenge.playlist}
        scoreToBeat={challenge.scoreToBeat}
        onAccept={() => start(challenge.playlist, 1, challenge.scoreToBeat)}
        onDecline={() => setChallengeDismissed(true)}
      />
    );
  }

  return <BlindTestSetup onStart={start} challenge={challenge?.kind === 'settings' ? challenge.config : null} />;
}
