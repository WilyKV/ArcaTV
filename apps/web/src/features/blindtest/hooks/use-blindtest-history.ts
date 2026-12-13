import { useCallback, useSyncExternalStore } from 'react';

import type { BlindTestHistoryEntry, BlindTestSummary, BlindTestMediaFilter, BlindTestAnswerMode, BlindTestDifficulty } from '@arcatv/shared';

import {
  addBlindTestHistory,
  clearBlindTestHistory,
  readBlindTestHistory,
} from '../../../lib/storage/local/blindtest-history-store.js';
import { storageModeStore } from '../../../lib/storage/storage-mode.js';

const ANONYMOUS_USER_ID = 'anonymous';

function currentUserId(): string {
  return storageModeStore.get().userId ?? ANONYMOUS_USER_ID;
}

/**
 * Reactive blind-test history: reads the per-user localStorage list and
 * re-renders when a new game is recorded. A tiny module-level notifier drives
 * `useSyncExternalStore` so every mounted consumer (results screen, setup
 * "personal best") stays in sync after `record()`.
 */
const subscribers = new Set<() => void>();
function notify(): void {
  for (const callback of subscribers) callback();
}
function subscribe(callback: () => void): () => void {
  subscribers.add(callback);
  return () => {
    subscribers.delete(callback);
  };
}

// Snapshot cache: useSyncExternalStore requires a stable reference between
// notifications, so we only rebuild the array when the store actually changes.
let cachedUserId: string | null = null;
let cachedSnapshot: BlindTestHistoryEntry[] = [];

function getSnapshot(): BlindTestHistoryEntry[] {
  const userId = currentUserId();
  if (userId !== cachedUserId) {
    cachedUserId = userId;
    cachedSnapshot = readBlindTestHistory(userId);
  }
  return cachedSnapshot;
}

function refresh(): void {
  cachedSnapshot = readBlindTestHistory(currentUserId());
  cachedUserId = currentUserId();
  notify();
}

export interface RecordedRunMeta {
  readonly mediaFilter: BlindTestMediaFilter;
  readonly answerMode: BlindTestAnswerMode;
  readonly difficulty: BlindTestDifficulty;
}

export interface UseBlindTestHistory {
  readonly entries: readonly BlindTestHistoryEntry[];
  readonly bestScore: number;
  record: (summary: BlindTestSummary, meta: RecordedRunMeta, playedAtIso: string, id: string) => void;
  clear: () => void;
}

export function useBlindTestHistory(): UseBlindTestHistory {
  const entries = useSyncExternalStore(subscribe, getSnapshot, () => cachedSnapshot);

  const record = useCallback(
    (summary: BlindTestSummary, meta: RecordedRunMeta, playedAtIso: string, id: string): void => {
      addBlindTestHistory(currentUserId(), {
        id,
        playedAt: playedAtIso,
        summary,
        mediaFilter: meta.mediaFilter,
        answerMode: meta.answerMode,
        difficulty: meta.difficulty,
      });
      refresh();
    },
    [],
  );

  const clear = useCallback((): void => {
    clearBlindTestHistory(currentUserId());
    refresh();
  }, []);

  const bestScore = entries.reduce((best, entry) => Math.max(best, entry.summary.score), 0);

  return { entries, bestScore, record, clear };
}
