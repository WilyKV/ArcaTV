/**
 * Local-First import job bookkeeping. The cloud path persists ImportJob +
 * ImportRecord rows the UI polls/pages; the local path resolves synchronously,
 * so it stores the finished job and its unresolved records here (per-user
 * localStorage) purely so the same import UI (progress, report, failures list)
 * can read them back.
 */
import type { ImportJobResponse, ImportRecord } from '@arcatv/shared';

export interface StoredImportJob {
  job: ImportJobResponse;
  unresolvedRecords: ImportRecord[];
}

const STORAGE_PREFIX = 'arcatv:import:jobs:';

function storageKey(userId: string): string {
  return `${STORAGE_PREFIX}${userId}`;
}

function readAll(userId: string): StoredImportJob[] {
  const raw = localStorage.getItem(storageKey(userId));
  if (raw === null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredImportJob[]) : [];
  } catch {
    return [];
  }
}

function writeAll(userId: string, jobs: StoredImportJob[]): void {
  localStorage.setItem(storageKey(userId), JSON.stringify(jobs));
}

/** Prepends the entry so listImportJobs returns newest-first, matching the cloud order. */
export function saveImportJob(userId: string, entry: StoredImportJob): void {
  writeAll(userId, [entry, ...readAll(userId)]);
}

export function listImportJobsLocal(userId: string): ImportJobResponse[] {
  return readAll(userId).map((entry) => entry.job);
}

export function getImportJobLocal(userId: string, jobId: string): ImportJobResponse | null {
  return readAll(userId).find((entry) => entry.job.id === jobId)?.job ?? null;
}

export function getUnresolvedRecordsLocal(userId: string, jobId: string): ImportRecord[] {
  return readAll(userId).find((entry) => entry.job.id === jobId)?.unresolvedRecords ?? [];
}

/**
 * Marks one stored unresolved record as resolved (the user re-added it by hand):
 * drops it from the job's failures list, counts it as processed, decrements the
 * unresolved count, and clears the COMPLETED_WITH_ERRORS status once nothing is
 * left unresolved. Mirrors the cloud counter refresh. Returns the updated job,
 * or null when the job or record is unknown.
 */
export function resolveUnresolvedRecordLocal(
  userId: string,
  jobId: string,
  recordId: string,
): ImportJobResponse | null {
  const all = readAll(userId);
  const index = all.findIndex((entry) => entry.job.id === jobId);
  if (index === -1) return null;

  const entry = all[index];
  if (entry === undefined) return null;
  const remaining = entry.unresolvedRecords.filter((record) => record.id !== recordId);
  if (remaining.length === entry.unresolvedRecords.length) return null;

  const unresolvedRecords = Math.max(0, entry.job.unresolvedRecords - 1);
  const status =
    unresolvedRecords === 0 && entry.job.status === 'COMPLETED_WITH_ERRORS' ? 'COMPLETED' : entry.job.status;
  const updatedJob: ImportJobResponse = {
    ...entry.job,
    status,
    processedRecords: entry.job.processedRecords + 1,
    unresolvedRecords,
  };

  const next = [...all];
  next[index] = { job: updatedJob, unresolvedRecords: remaining };
  writeAll(userId, next);
  return updatedJob;
}
