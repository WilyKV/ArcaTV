import { useCallback, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { TrackStatus, type MediaSearchResult } from '@arcatv/shared';

import { searchHistoryTitle } from '../../../lib/api/endpoints/catalog.api.js';
import { addTrackedItem } from '../../../lib/api/endpoints/tracking.storage.js';
import { ApiError } from '../../../lib/api/errors.js';
import { parseWatchHistoryCsv, type ParsedWatchEntry, type WatchHistoryFormat, type WatchHistoryProfile } from '../lib/streaming-csv.js';

/** Leave part of the catalog's 30-request-per-minute budget for navigation. */
const BATCH_SIZE = 20;
const RESOLVE_CONCURRENCY = 4;
const MAX_CSV_BYTES = 5 * 1024 * 1024;
const MAX_CATALOG_TITLE_LENGTH = 200;

export interface ImportCandidate {
  readonly key: string;
  readonly entry: ParsedWatchEntry;
  readonly match: MediaSearchResult | null;
  readonly options: readonly MediaSearchResult[];
  readonly selected: boolean;
}

export type ImportPhase = 'idle' | 'reading' | 'profile' | 'ready' | 'resolving' | 'review' | 'applying' | 'done';

export interface ImportReport {
  readonly added: number;
  readonly failed: number;
}

export interface WatchHistoryImport {
  readonly phase: ImportPhase;
  readonly candidates: readonly ImportCandidate[];
  readonly profiles: readonly WatchHistoryProfile[];
  readonly remaining: number;
  readonly batchCount: number;
  readonly progress: number;
  readonly report: ImportReport | null;
  readonly error: string | null;
  readonly start: (file: File) => Promise<void>;
  readonly chooseProfile: (index: number) => void;
  readonly resolve: () => Promise<void>;
  readonly toggle: (key: string) => void;
  readonly chooseMatch: (key: string, index: number) => void;
  readonly apply: () => Promise<void>;
  readonly next: () => void;
  readonly reset: () => void;
}

async function inChunks<T, R>(items: readonly T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    const chunk = items.slice(i, i + size);
    out.push(...(await Promise.all(chunk.map(fn))));
  }
  return out;
}

/**
 * Reads the file locally and waits for permission before looking up titles.
 */
export function useWatchHistoryImport(format: WatchHistoryFormat): WatchHistoryImport {
  const queryClient = useQueryClient();
  const [phase, setPhase] = useState<ImportPhase>('idle');
  const [candidates, setCandidates] = useState<ImportCandidate[]>([]);
  const [entries, setEntries] = useState<readonly ParsedWatchEntry[]>([]);
  const [profiles, setProfiles] = useState<readonly WatchHistoryProfile[]>([]);
  const [offset, setOffset] = useState(0);
  const [progress, setProgress] = useState(0);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reset = useCallback(() => {
    setPhase('idle');
    setCandidates([]);
    setEntries([]);
    setProfiles([]);
    setOffset(0);
    setProgress(0);
    setReport(null);
    setError(null);
  }, []);

  const start = useCallback(async (file: File) => {
    setError(null);
    setEntries([]);
    setReport(null);
    setProgress(0);
    if (file.size > MAX_CSV_BYTES) {
      setError('size');
      setPhase('idle');
      return;
    }
    setPhase('reading');
    let parsed: WatchHistoryProfile[];
    try {
      parsed = parseWatchHistoryCsv(await file.text(), format);
    } catch {
      setError('parse');
      setPhase('idle');
      return;
    }
    if (parsed.length === 0) {
      setError('empty');
      setPhase('idle');
      return;
    }
    if (parsed.length === 1 && parsed[0]?.name === null) {
      setEntries(parsed[0].entries);
      setPhase('ready');
    } else {
      setProfiles(parsed);
      setPhase('profile');
    }
  }, [format]);

  const chooseProfile = useCallback((index: number) => {
    const profile = profiles[index];
    if (profile === undefined) return;
    setEntries(profile.entries);
    setProfiles([]);
    setPhase('ready');
  }, [profiles]);

  const resolve = useCallback(async () => {
    if (phase !== 'ready') return;
    setError(null);
    setPhase('resolving');

    const batch = entries.slice(offset, offset + BATCH_SIZE);
    const resolved: ImportCandidate[] = [];
    for (let i = 0; i < batch.length; i += RESOLVE_CONCURRENCY) {
      try {
        const group = await Promise.all(batch.slice(i, i + RESOLVE_CONCURRENCY).map(resolveTitle));
        resolved.push(...group);
        setProgress(Math.round((resolved.length / batch.length) * 100));
      } catch {
        setError('catalog');
        break;
      }
    }
    setCandidates(resolved);
    setOffset(offset + resolved.length);
    if (resolved.length === 0) {
      setPhase('ready');
      return;
    }
    setPhase('review');
  }, [entries, offset, phase]);

  const toggle = useCallback((key: string) => {
    setCandidates((prev) =>
      prev.map((candidate) =>
        candidate.key === key && candidate.match !== null
          ? { ...candidate, selected: !candidate.selected }
          : candidate,
      ),
    );
  }, []);

  const chooseMatch = useCallback((key: string, index: number) => {
    setCandidates((previous) => previous.map((candidate) => candidate.key === key
      ? { ...candidate, match: candidate.options[index] ?? null }
      : candidate));
  }, []);

  const next = useCallback(() => {
    setCandidates([]);
    setProgress(0);
    setReport(null);
    setPhase('ready');
  }, []);

  const apply = useCallback(async () => {
    const chosen = candidates.filter((candidate) => candidate.selected && candidate.match !== null);
    if (chosen.length === 0) return;
    setPhase('applying');
    let added = 0;
    let failed = 0;
    await inChunks(chosen, RESOLVE_CONCURRENCY, async (candidate) => {
      const match = candidate.match;
      if (match === null) return;
      try {
        const mediaType = match.mediaType === 'MOVIE' ? 'movie' : 'show';
        await addTrackedItem({
          tmdbId: match.tmdbId,
          mediaType,
          status: TrackStatus.WATCHING,
        });
        added += 1;
      } catch (issue) {
        if (issue instanceof ApiError && issue.status === 409) added += 1;
        else failed += 1;
      }
    });
    void queryClient.invalidateQueries({ queryKey: ['library'] });
    void queryClient.invalidateQueries({ queryKey: ['gamification'] });
    setReport({ added, failed });
    setPhase('done');
  }, [candidates, queryClient]);

  const remaining = entries.length - offset;
  return { phase, candidates, profiles, remaining, batchCount: Math.min(BATCH_SIZE, remaining),
    progress, report, error, start, chooseProfile, resolve, toggle, chooseMatch, apply, next, reset };
}

async function resolveTitle(entry: ParsedWatchEntry): Promise<ImportCandidate> {
  const key = entry.title.normalize('NFKC').toLowerCase();
  if (entry.title.length > MAX_CATALOG_TITLE_LENGTH) {
    return { key, entry, match: null, options: [], selected: false };
  }
  const result = await searchHistoryTitle({ query: entry.title, type: entry.title === entry.rawTitle ? 'all' : 'show' });
  const exact = result.results.filter((item) => item.title.normalize('NFKC').toLowerCase() === key);
  const options = exact.length > 0 ? exact : result.results;
  return { key, entry, match: options[0] ?? null, options, selected: exact.length === 1 };
}
