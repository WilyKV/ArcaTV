import { useCallback, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { TrackStatus, type MediaSearchResult } from '@arcatv/shared';

import { searchCatalog } from '../../../lib/api/endpoints/catalog.api.js';
import { addTrackedItem } from '../../../lib/api/endpoints/tracking.storage.js';
import { parseWatchHistoryCsv, type ParsedWatchEntry } from '../lib/streaming-csv.js';

/** Cap on distinct titles resolved per import — keeps a huge history responsive. */
export const MAX_TITLES = 80;
const RESOLVE_CONCURRENCY = 5;

export interface ImportCandidate {
  readonly key: string;
  readonly entry: ParsedWatchEntry;
  readonly match: MediaSearchResult | null;
  readonly selected: boolean;
}

export type ImportPhase = 'idle' | 'resolving' | 'review' | 'applying' | 'done';

export interface ImportReport {
  readonly added: number;
  readonly failed: number;
}

export interface WatchHistoryImport {
  readonly phase: ImportPhase;
  readonly candidates: readonly ImportCandidate[];
  readonly truncated: number;
  readonly progress: number;
  readonly report: ImportReport | null;
  readonly error: string | null;
  readonly start: (file: File) => Promise<void>;
  readonly toggle: (key: string) => void;
  readonly apply: () => Promise<void>;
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
 * Drives the CSV watch-history import: parse → resolve each distinct title
 * against the ArcaTV catalog (top hit) → let the user review/deselect → add the
 * selected titles to their library as "Terminé". Runs entirely over existing,
 * storage-mode-aware endpoints (works for both cloud and local accounts).
 */
export function useWatchHistoryImport(): WatchHistoryImport {
  const queryClient = useQueryClient();
  const [phase, setPhase] = useState<ImportPhase>('idle');
  const [candidates, setCandidates] = useState<ImportCandidate[]>([]);
  const [truncated, setTruncated] = useState(0);
  const [progress, setProgress] = useState(0);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reset = useCallback(() => {
    setPhase('idle');
    setCandidates([]);
    setTruncated(0);
    setProgress(0);
    setReport(null);
    setError(null);
  }, []);

  const start = useCallback(async (file: File) => {
    setError(null);
    setReport(null);
    setProgress(0);
    let entries: ParsedWatchEntry[];
    try {
      entries = parseWatchHistoryCsv(await file.text());
    } catch {
      setError('parse');
      setPhase('idle');
      return;
    }
    if (entries.length === 0) {
      setError('empty');
      setPhase('idle');
      return;
    }
    const kept = entries.slice(0, MAX_TITLES);
    setTruncated(entries.length - kept.length);
    setPhase('resolving');

    let done = 0;
    const resolved = await inChunks(kept, RESOLVE_CONCURRENCY, async (entry): Promise<ImportCandidate> => {
      let match: MediaSearchResult | null = null;
      try {
        const result = await searchCatalog({ query: entry.title, type: 'all' });
        match = result.results[0] ?? null;
      } catch {
        match = null;
      }
      done += 1;
      setProgress(Math.round((done / kept.length) * 100));
      return { key: entry.title.toLowerCase(), entry, match, selected: match !== null };
    });

    setCandidates(resolved);
    setPhase('review');
  }, []);

  const toggle = useCallback((key: string) => {
    setCandidates((prev) =>
      prev.map((candidate) =>
        candidate.key === key && candidate.match !== null
          ? { ...candidate, selected: !candidate.selected }
          : candidate,
      ),
    );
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
        await addTrackedItem({ tmdbId: match.tmdbId, mediaType, status: TrackStatus.COMPLETED });
        added += 1;
      } catch {
        failed += 1;
      }
    });
    void queryClient.invalidateQueries({ queryKey: ['library'] });
    void queryClient.invalidateQueries({ queryKey: ['gamification'] });
    setReport({ added, failed });
    setPhase('done');
  }, [candidates, queryClient]);

  return { phase, candidates, truncated, progress, report, error, start, toggle, apply, reset };
}
