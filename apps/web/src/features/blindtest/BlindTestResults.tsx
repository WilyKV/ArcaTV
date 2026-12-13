import type { JSX } from 'react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  aggregateBlindTestHistory,
  newlyEarnedBlindTestBadges,
  type BlindTestPlaylist,
  type BlindTestRoundResult,
  type BlindTestSummary,
} from '@arcatv/shared';

import { Button } from '../../components/ui/Button.js';
import { exactChallengeUrl } from './blindtest-share.js';
import { useBlindTestHistory } from './hooks/use-blindtest-history.js';

export interface BlindTestResultsProps {
  readonly playlist: BlindTestPlaylist;
  readonly results: readonly BlindTestRoundResult[];
  readonly summary: BlindTestSummary;
  readonly playerCount: number;
  /** A friend's score to beat when this was an accepted exact challenge. */
  readonly scoreToBeat: number | null;
  readonly onPlay: (playlist: BlindTestPlaylist) => void;
  readonly onExit: () => void;
}

interface PlayerStanding {
  readonly player: number;
  readonly score: number;
  readonly correct: number;
  readonly rounds: number;
}

/** Splits results per player (round index modulo player count) for pass-and-play. */
function standings(results: readonly BlindTestRoundResult[], playerCount: number): PlayerStanding[] {
  const byPlayer = new Map<number, PlayerStanding>();
  for (const result of results) {
    const player = (result.roundIndex % playerCount) + 1;
    const prev = byPlayer.get(player) ?? { player, score: 0, correct: 0, rounds: 0 };
    byPlayer.set(player, {
      player,
      score: prev.score + result.points,
      correct: prev.correct + (result.outcome === 'correct' ? 1 : 0),
      rounds: prev.rounds + 1,
    });
  }
  return [...byPlayer.values()].sort((a, b) => b.score - a.score);
}

function missedPlaylist(playlist: BlindTestPlaylist, results: readonly BlindTestRoundResult[]): BlindTestPlaylist {
  const missed = new Set(results.filter((r) => r.outcome !== 'correct').map((r) => r.roundIndex));
  const rounds = playlist.rounds.filter((round) => missed.has(round.index)).map((round, index) => ({ ...round, index }));
  return { seed: `${playlist.seed}-retry`, config: playlist.config, rounds };
}

/** Accuracy → a medal emoji + tone for the celebratory header. */
function medalFor(accuracy: number): { readonly emoji: string; readonly ring: string } {
  if (accuracy >= 90) return { emoji: '🥇', ring: 'from-amber-500/30 to-amber-500/0' };
  if (accuracy >= 70) return { emoji: '🥈', ring: 'from-slate-300/25 to-slate-300/0' };
  if (accuracy >= 50) return { emoji: '🥉', ring: 'from-orange-600/25 to-orange-600/0' };
  return { emoji: '🎬', ring: 'from-sky-500/20 to-sky-500/0' };
}

function Stat({ label, value }: { readonly label: string; readonly value: string }): JSX.Element {
  return (
    <div className="flex flex-col items-center gap-1 rounded-xl border border-slate-800 bg-slate-900/50 px-4 py-3">
      <span className="text-2xl font-bold tabular-nums text-slate-50">{value}</span>
      <span className="text-xs uppercase tracking-wide text-slate-500">{label}</span>
    </div>
  );
}

function ShareButton({ playlist, score }: { readonly playlist: BlindTestPlaylist; readonly score: number }): JSX.Element {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);

  async function handleShare(): Promise<void> {
    // Share the EXACT playlist + this score, so a friend plays the same rounds
    // and their score is directly, fairly comparable (a cheat-free duel).
    const url = exactChallengeUrl(playlist, score, window.location.origin);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked (e.g. insecure context) — surface the URL via prompt.
      window.prompt(t('blindTest.results.shareFallback'), url);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void handleShare()}
      className="rounded-md border border-slate-700 px-4 py-2 text-sm font-medium text-slate-200 hover:border-slate-500"
    >
      {copied ? t('blindTest.results.shareCopied') : t('blindTest.results.share')}
    </button>
  );
}

export function BlindTestResults({ playlist, results, summary, playerCount, scoreToBeat, onPlay, onExit }: BlindTestResultsProps): JSX.Element {
  const { t } = useTranslation();
  const { bestScore, entries } = useBlindTestHistory();
  const missed = results.filter((r) => r.outcome !== 'correct');
  const roundsByIndex = new Map(playlist.rounds.map((round) => [round.index, round]));
  const isNewBest = playerCount <= 1 && summary.score > 0 && summary.score >= bestScore;
  const medal = medalFor(summary.accuracyPercent);
  const ranking = playerCount > 1 ? standings(results, playerCount) : [];
  const duelWon = scoreToBeat !== null ? summary.score >= scoreToBeat : null;

  // Badges unlocked by THIS game: the most recent history entry (index 0) is the
  // run we just recorded, so "before" is the aggregate without it.
  const after = aggregateBlindTestHistory(entries);
  const before = aggregateBlindTestHistory(entries.slice(1));
  const unlockedBadges = newlyEarnedBlindTestBadges(before, after);

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <div className={`flex flex-col items-center gap-2 rounded-2xl bg-gradient-to-b ${medal.ring} py-6 text-center`}>
        <span className="text-6xl" aria-hidden="true">
          {medal.emoji}
        </span>
        <h1 className="text-2xl font-bold text-slate-50">{t('blindTest.results.title')}</h1>
        {isNewBest && (
          <span className="bt-animate-pop rounded-full bg-amber-500/15 px-3 py-1 text-sm font-semibold text-amber-300">
            {t('blindTest.results.newBest')}
          </span>
        )}
      </div>

      {duelWon !== null && (
        <div
          className={`bt-animate-pop rounded-xl border px-4 py-3 text-center text-sm font-semibold ${
            duelWon ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200' : 'border-red-500/40 bg-red-500/10 text-red-200'
          }`}
        >
          {duelWon ? t('blindTest.challenge.won', { score: summary.score, target: scoreToBeat }) : t('blindTest.challenge.lost', { score: summary.score, target: scoreToBeat })}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label={t('blindTest.results.score')} value={String(summary.score)} />
        <Stat label={t('blindTest.results.accuracy')} value={`${String(summary.accuracyPercent)}%`} />
        <Stat label={t('blindTest.results.correct')} value={`${String(summary.correctCount)}/${String(summary.totalRounds)}`} />
        <Stat label={t('blindTest.results.bestCombo')} value={String(summary.bestCombo)} />
      </div>

      {ranking.length > 0 && (
        <div className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold text-slate-300">{t('blindTest.results.rankingTitle')}</h2>
          <ol className="flex flex-col gap-1">
            {ranking.map((standing, position) => (
              <li
                key={standing.player}
                className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-2 ${
                  position === 0 ? 'border-amber-500/40 bg-amber-500/10' : 'border-slate-800 bg-slate-900/40'
                }`}
              >
                <span className="flex items-center gap-2 text-sm text-slate-100">
                  <span className="tabular-nums text-slate-400">{position + 1}.</span>
                  {position === 0 && <span aria-hidden="true">👑</span>}
                  {t('blindTest.play.player', { number: standing.player })}
                </span>
                <span className="flex items-center gap-3 text-sm">
                  <span className="text-slate-400">{t('blindTest.results.playerCorrect', { correct: standing.correct, rounds: standing.rounds })}</span>
                  <span className="font-semibold text-slate-100 tabular-nums">{standing.score}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {unlockedBadges.length > 0 && (
        <div className="bt-animate-fade-up flex flex-col gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
          <span className="text-sm font-semibold text-amber-300">{t('blindTest.results.badgesUnlocked')}</span>
          <div className="flex flex-wrap gap-2">
            {unlockedBadges.map((id) => (
              <span key={id} className="rounded-full bg-amber-500/15 px-3 py-1 text-sm text-amber-200">
                🏅 {t(`blindTest.badges.${id}`)}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={() => onPlay(playlist)}>
          {t('blindTest.results.replaySame')}
        </Button>
        {missed.length > 0 && (
          <button
            type="button"
            onClick={() => onPlay(missedPlaylist(playlist, results))}
            className="rounded-md border border-slate-700 px-4 py-2 text-sm font-medium text-slate-200 hover:border-slate-500"
          >
            {t('blindTest.results.replayMissed', { count: missed.length })}
          </button>
        )}
        <ShareButton playlist={playlist} score={summary.score} />
        <button
          type="button"
          onClick={onExit}
          className="rounded-md border border-slate-700 px-4 py-2 text-sm font-medium text-slate-200 hover:border-slate-500"
        >
          {t('blindTest.results.newGame')}
        </button>
      </div>

      {missed.length > 0 && (
        <div className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold text-slate-300">{t('blindTest.results.missedTitle')}</h2>
          <ul className="flex flex-col gap-1">
            {missed.map((result) => {
              const round = roundsByIndex.get(result.roundIndex);
              if (round === undefined) return null;
              const href = round.mediaType === 'show' ? `/shows/${String(round.tmdbId)}` : `/movies/${String(round.tmdbId)}`;
              return (
                <li key={result.roundIndex}>
                  <a
                    href={href}
                    className="flex items-center justify-between gap-3 rounded-md border border-slate-800 bg-slate-900/40 px-3 py-2 text-sm text-slate-200 hover:border-slate-600"
                  >
                    <span className="truncate">{round.title}</span>
                    <span className="shrink-0 text-xs text-slate-500">{t(`blindTest.player.${result.outcome}`)}</span>
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
