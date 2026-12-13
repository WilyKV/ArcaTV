import type { JSX, ReactNode } from 'react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  DIFFICULTY_PRESETS,
  MAX_BLIND_TEST_ROUND_COUNT,
  MAX_TIMER_SECONDS,
  MIN_TIMER_SECONDS,
  aggregateBlindTestHistory,
  availablePool,
  evaluateBlindTestBadges,
  generatePlaylist,
  type BlindTestAnswerMode,
  type BlindTestConfig,
  type BlindTestDifficulty,
  type BlindTestMediaFilter,
  type BlindTestPlaylist,
  type BlindTestVisualMode,
} from '@arcatv/shared';

import { Button } from '../../components/ui/Button.js';
import { EmptyState } from '../../components/ui/EmptyState.js';
import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { Spinner } from '../../components/ui/Spinner.js';
import { DEFAULT_SETUP, dailySeed, randomSeed, type BlindTestSetupState } from './blindtest-config.js';
import { useBlindTestHistory } from './hooks/use-blindtest-history.js';
import { poolFromLibrary, useBlindTestLibrary, type BlindTestSource } from './hooks/use-blindtest-pool.js';

export interface BlindTestSetupProps {
  readonly onStart: (playlist: BlindTestPlaylist, playerCount: number) => void;
  /** A shared "défi" parsed from the URL — pre-fills the form and shows a banner. */
  readonly challenge?: Partial<BlindTestConfig> | null;
}

const SOURCES: readonly BlindTestSource[] = ['watched', 'completed', 'all'];
const MEDIA_FILTERS: readonly BlindTestMediaFilter[] = ['both', 'show', 'movie'];
const ANSWER_MODES: readonly BlindTestAnswerMode[] = ['mcq', 'free', 'selfEval'];
const DIFFICULTIES: readonly BlindTestDifficulty[] = ['easy', 'normal', 'hard'];
const VISUAL_MODES: readonly BlindTestVisualMode[] = ['poster', 'synopsis'];
const MAX_PLAYERS = 6;

function clampCount(value: number, max: number): number {
  if (Number.isNaN(value)) return 0;
  return Math.max(0, Math.min(value, Math.min(max, MAX_BLIND_TEST_ROUND_COUNT)));
}

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }): JSX.Element {
  return (
    <section className="flex flex-col gap-4 rounded-xl border border-slate-800 bg-slate-900/40 p-4">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">{title}</h2>
      {children}
    </section>
  );
}

function Segmented<T extends string>({
  legend,
  options,
  value,
  labelFor,
  onChange,
}: {
  readonly legend: string;
  readonly options: readonly T[];
  readonly value: T;
  readonly labelFor: (option: T) => string;
  readonly onChange: (option: T) => void;
}): JSX.Element {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-sm font-medium text-slate-300">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={value === option}
            onClick={() => onChange(option)}
            className="rounded-full border border-slate-700 px-3 py-1.5 text-sm text-slate-300 transition-colors aria-pressed:border-sky-500 aria-pressed:bg-sky-500/15 aria-pressed:text-sky-300"
          >
            {labelFor(option)}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function CountField({
  label,
  value,
  available,
  onChange,
}: {
  readonly label: string;
  readonly value: number;
  readonly available: number;
  readonly onChange: (value: number) => void;
}): JSX.Element {
  const { t } = useTranslation();
  return (
    <label className="flex flex-col gap-1">
      <span className="text-sm font-medium text-slate-300">{label}</span>
      <input
        type="number"
        min={0}
        max={Math.min(available, MAX_BLIND_TEST_ROUND_COUNT)}
        value={value}
        onChange={(event) => onChange(clampCount(Number(event.target.value), available))}
        className="w-24 rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100"
      />
      <span className="text-xs text-slate-500">{t('blindTest.setup.available', { count: available })}</span>
    </label>
  );
}

function Toggle({
  id,
  label,
  description,
  checked,
  onChange,
}: {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
}): JSX.Element {
  return (
    <div className="flex items-start gap-3">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 h-4 w-4 accent-sky-500"
      />
      <label htmlFor={id} className="flex cursor-pointer flex-col">
        <span className="text-sm font-medium text-slate-200">{label}</span>
        <span className="text-xs text-slate-500">{description}</span>
      </label>
    </div>
  );
}

export function BlindTestSetup({ onStart, challenge }: BlindTestSetupProps): JSX.Element {
  const { t } = useTranslation();
  const { data: library, isPending, isError } = useBlindTestLibrary();
  const { bestScore, entries } = useBlindTestHistory();
  const [setup, setSetup] = useState<BlindTestSetupState>(() => {
    if (challenge == null) return DEFAULT_SETUP;
    const supported = (challenge.visualModes ?? DEFAULT_SETUP.visualModes).filter((mode) => VISUAL_MODES.includes(mode));
    return {
      ...DEFAULT_SETUP, ...challenge, source: DEFAULT_SETUP.source,
      visualModes: supported.length > 0 ? supported : ['poster'],
    };
  });
  const [players, setPlayers] = useState(1);

  const pool = useMemo(() => (library === undefined ? [] : poolFromLibrary(library, setup.source)), [library, setup.source]);
  const availability = useMemo(
    () => availablePool(pool, setup.mediaFilter, setup.ratingMin),
    [pool, setup.mediaFilter, setup.ratingMin],
  );
  const earnedBadges = useMemo(() => {
    const badges = evaluateBlindTestBadges(aggregateBlindTestHistory(entries));
    return { earned: badges.filter((b) => b.earned), total: badges.length };
  }, [entries]);

  function patch(changes: Partial<BlindTestSetupState>): void {
    setSetup((prev) => ({ ...prev, ...changes }));
  }

  function toStart(state: BlindTestSetupState, playerCount: number): void {
    // Sudden death is a solo mechanic — ignore it in pass-and-play.
    const useSuddenDeath = state.suddenDeath === true && playerCount <= 1;
    const config: BlindTestConfig = {
      mediaFilter: state.mediaFilter,
      showCount: state.showCount,
      movieCount: state.movieCount,
      visualModes: state.visualModes,
      answerMode: state.answerMode,
      difficulty: state.difficulty,
      timerSeconds: state.timerSeconds,
      ratingMin: state.ratingMin,
      ...(useSuddenDeath ? { suddenDeath: true } : {}),
      seed: state.seed,
    };
    onStart(generatePlaylist(pool, config), playerCount);
  }

  function handleStart(): void {
    toStart({ ...setup, seed: randomSeed() }, players);
  }

  function handleAcceptChallenge(): void {
    toStart(setup, players); // keep the shared seed exactly
  }

  function handleDaily(): void {
    toStart(
      {
        ...setup,
        mediaFilter: 'both',
        showCount: 6,
        movieCount: 4,
        visualModes: ['poster'],
        answerMode: 'mcq',
        difficulty: 'normal',
        timerSeconds: DIFFICULTY_PRESETS.normal.timerSeconds,
        ratingMin: null,
        suddenDeath: false,
        seed: dailySeed(),
      },
      1,
    );
  }

  function toggleVisualMode(mode: BlindTestVisualMode): void {
    const has = setup.visualModes.includes(mode);
    const next = has ? setup.visualModes.filter((m) => m !== mode) : [...setup.visualModes, mode];
    if (next.length === 0) return;
    patch({ visualModes: next });
  }

  if (isPending) return <Spinner />;
  if (isError) return <ErrorBanner message={t('errors.generic')} />;

  const requestedRounds =
    (setup.mediaFilter === 'movie' ? 0 : Math.min(setup.showCount, availability.shows)) +
    (setup.mediaFilter === 'show' ? 0 : Math.min(setup.movieCount, availability.movies));
  const canStart = availability.total > 0 && requestedRounds > 0;

  if (pool.length === 0 && setup.source === 'watched') {
    return (
      <EmptyState
        title={t('blindTest.setup.emptyTitle')}
        description={t('blindTest.setup.emptyDescription')}
        action={<a href="/library">{t('blindTest.setup.emptyCta')}</a>}
      />
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Hero */}
      <div className="flex items-center gap-4 rounded-2xl bg-gradient-to-br from-sky-500/15 via-slate-900/0 to-fuchsia-500/10 p-5">
        <span className="text-4xl" aria-hidden="true">
          🎬
        </span>
        <div className="flex flex-col gap-1">
          <h1 className="text-xl font-semibold text-slate-100">{t('blindTest.title')}</h1>
          <p className="text-sm text-slate-400">{t('blindTest.setup.intro')}</p>
        </div>
      </div>

      {/* Shared challenge banner */}
      {challenge != null && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-fuchsia-500/40 bg-fuchsia-500/10 p-4">
          <div className="flex items-center gap-2 text-sm text-fuchsia-200">
            <span aria-hidden="true">⚔️</span>
            <span>{t('blindTest.setup.challengeBanner')}</span>
          </div>
          <Button type="button" onClick={handleAcceptChallenge} disabled={!canStart}>
            {t('blindTest.setup.acceptChallenge')}
          </Button>
        </div>
      )}

      {/* Palmarès */}
      {(bestScore > 0 || entries.length > 0) && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/40 px-4 py-3 text-sm">
          <span className="font-semibold text-amber-300">🏆 {t('blindTest.setup.bestScore', { score: bestScore })}</span>
          <span className="text-slate-500">{t('blindTest.setup.gamesPlayed', { count: entries.length })}</span>
          <span className="text-slate-500">
            {t('blindTest.setup.badgeCount', { earned: earnedBadges.earned.length, total: earnedBadges.total })}
          </span>
          <div className="flex flex-wrap gap-1">
            {earnedBadges.earned.slice(0, 6).map((badge) => (
              <span key={badge.id} title={t(`blindTest.badges.${badge.id}`)} aria-hidden="true">
                🏅
              </span>
            ))}
          </div>
        </div>
      )}

      <Section title={t('blindTest.setup.sectionSelection')}>
        <div className="grid gap-5 sm:grid-cols-2">
          <Segmented
            legend={t('blindTest.setup.source')}
            options={SOURCES}
            value={setup.source}
            labelFor={(option) => t(`blindTest.setup.sources.${option}`)}
            onChange={(source) => patch({ source })}
          />
          <Segmented
            legend={t('blindTest.setup.mediaFilter')}
            options={MEDIA_FILTERS}
            value={setup.mediaFilter}
            labelFor={(option) => t(`blindTest.setup.mediaFilters.${option}`)}
            onChange={(mediaFilter) => patch({ mediaFilter })}
          />
        </div>
        <div className="flex flex-wrap items-end gap-6">
          {setup.mediaFilter !== 'movie' && (
            <CountField
              label={t('blindTest.setup.showCount')}
              value={setup.showCount}
              available={availability.shows}
              onChange={(showCount) => patch({ showCount })}
            />
          )}
          {setup.mediaFilter !== 'show' && (
            <CountField
              label={t('blindTest.setup.movieCount')}
              value={setup.movieCount}
              available={availability.movies}
              onChange={(movieCount) => patch({ movieCount })}
            />
          )}
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-slate-300">{t('blindTest.setup.ratingMin')}</span>
            <select
              value={setup.ratingMin === null ? '' : String(setup.ratingMin)}
              onChange={(event) => patch({ ratingMin: event.target.value === '' ? null : Number(event.target.value) })}
              className="w-32 rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100"
            >
              <option value="">{t('blindTest.setup.ratingAny')}</option>
              {Array.from({ length: 10 }, (_unused, i) => i + 1).map((rating) => (
                <option key={rating} value={rating}>
                  {rating}+
                </option>
              ))}
            </select>
          </label>
        </div>
      </Section>

      <Section title={t('blindTest.setup.sectionGame')}>
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-medium text-slate-300">{t('blindTest.setup.visualModes')}</legend>
          <div className="flex flex-wrap gap-2">
            {VISUAL_MODES.map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={setup.visualModes.includes(mode)}
                onClick={() => toggleVisualMode(mode)}
                className="rounded-full border border-slate-700 px-3 py-1.5 text-sm text-slate-300 transition-colors aria-pressed:border-sky-500 aria-pressed:bg-sky-500/15 aria-pressed:text-sky-300"
              >
                {t(`blindTest.setup.visualModeOptions.${mode}`)}
              </button>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-5 sm:grid-cols-2">
          <Segmented
            legend={t('blindTest.setup.answerMode')}
            options={ANSWER_MODES}
            value={setup.answerMode}
            labelFor={(option) => t(`blindTest.setup.answerModes.${option}`)}
            onChange={(answerMode) => patch({ answerMode })}
          />
          <Segmented
            legend={t('blindTest.setup.difficulty')}
            options={DIFFICULTIES}
            value={setup.difficulty}
            labelFor={(option) => t(`blindTest.setup.difficulties.${option}`)}
            onChange={(difficulty) => patch({ difficulty, timerSeconds: DIFFICULTY_PRESETS[difficulty].timerSeconds })}
          />
        </div>

        <label className="flex max-w-xs flex-col gap-1">
          <span className="text-sm font-medium text-slate-300">{t('blindTest.setup.timer', { seconds: setup.timerSeconds })}</span>
          <input
            type="range"
            min={MIN_TIMER_SECONDS}
            max={MAX_TIMER_SECONDS}
            step={5}
            value={setup.timerSeconds}
            onChange={(event) => patch({ timerSeconds: Number(event.target.value) })}
            className="accent-sky-500"
          />
        </label>

        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-medium text-slate-300">{t('blindTest.setup.players')}</legend>
          <div className="flex flex-wrap gap-2">
            {Array.from({ length: MAX_PLAYERS }, (_unused, i) => i + 1).map((count) => (
              <button
                key={count}
                type="button"
                aria-pressed={players === count}
                onClick={() => setPlayers(count)}
                className="min-w-9 rounded-full border border-slate-700 px-3 py-1.5 text-sm text-slate-300 transition-colors aria-pressed:border-sky-500 aria-pressed:bg-sky-500/15 aria-pressed:text-sky-300"
              >
                {count}
              </button>
            ))}
          </div>
          {players > 1 && <span className="text-xs text-slate-500">{t('blindTest.setup.playersHint')}</span>}
        </fieldset>

        {players <= 1 && (
          <Toggle
            id="blindtest-sudden-death"
            label={t('blindTest.setup.suddenDeath')}
            description={t('blindTest.setup.suddenDeathHint')}
            checked={setup.suddenDeath === true}
            onChange={(suddenDeath) => patch({ suddenDeath })}
          />
        )}
      </Section>

      {entries.length > 0 && (
        <details className="rounded-xl border border-slate-800 bg-slate-900/40">
          <summary className="cursor-pointer px-4 py-3 text-sm font-semibold uppercase tracking-wide text-slate-400">
            {t('blindTest.setup.historyTitle')}
          </summary>
          <ul className="flex flex-col gap-1 border-t border-slate-800 p-3">
            {entries.slice(0, 10).map((entry) => (
              <li key={entry.id} className="flex items-center justify-between gap-3 rounded-md bg-slate-900/60 px-3 py-2 text-sm">
                <span className="text-slate-400">
                  {new Date(entry.playedAt).toLocaleDateString()} · {t(`blindTest.setup.difficulties.${entry.difficulty}`)}
                </span>
                <span className="flex items-center gap-3">
                  <span className="text-slate-500">{entry.summary.accuracyPercent}%</span>
                  <span className="font-semibold text-slate-100 tabular-nums">{entry.summary.score}</span>
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {/* Actions */}
      <div className="sticky bottom-4 flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 bg-slate-950/80 p-3 backdrop-blur">
        <Button type="button" onClick={handleStart} disabled={!canStart}>
          ▶ {t('blindTest.setup.start', { count: requestedRounds })}
        </Button>
        <button
          type="button"
          onClick={handleDaily}
          disabled={availability.total === 0}
          className="rounded-md border border-slate-700 px-4 py-2 text-sm font-medium text-slate-200 hover:border-slate-500 disabled:cursor-not-allowed disabled:opacity-60"
        >
          🗓 {t('blindTest.setup.daily')}
        </button>
        {!canStart && <span className="text-xs text-slate-500">{t('blindTest.setup.notEnough')}</span>}
      </div>
    </div>
  );
}
