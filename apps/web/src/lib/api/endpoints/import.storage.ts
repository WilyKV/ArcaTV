/**
 * Import storage facade — Strategy switch between the cloud import API and the
 * Local-First flow, mirroring the other *.storage facades. The import hooks
 * import from here; the active strategy comes from storageModeStore.
 *
 * Cloud: the existing async job pipeline (upload → poll → records).
 * Local: upload resolves synchronously on the server (persisting nothing
 * user-scoped), the browser applies the payload to its on-device stores, and a
 * finished job + its unresolved records are kept locally so the same import UI
 * (progress, report, failures) reads back unchanged.
 */
import type {
  ImportJobListResponse,
  ImportJobResponse,
  ImportRecord,
  ImportRecordListResponse,
  ImportRecordStatus,
} from '@arcatv/shared';

import { storageModeStore } from '../../storage/storage-mode.js';
import { ApiError } from '../errors.js';
import { applyImportToLocal } from '../../storage/local/apply-import-to-local.js';
import {
  getImportJobLocal,
  getUnresolvedRecordsLocal,
  listImportJobsLocal,
  resolveUnresolvedRecordLocal,
  saveImportJob,
} from '../../storage/local/import-local-store.js';
import * as cloud from './import.api.js';

const ANONYMOUS_USER_ID = 'anonymous';
const DEFAULT_RECORDS_TAKE = 50;

function isLocal(): boolean {
  return storageModeStore.get().mode === 'local';
}

function currentUserId(): string {
  return storageModeStore.get().userId ?? ANONYMOUS_USER_ID;
}

function jobNotFound(): ApiError {
  return new ApiError({ type: 'about:blank', title: 'Not Found', status: 404, code: 'IMPORT_JOB_NOT_FOUND' });
}

async function localUpload(userId: string, file: File): Promise<ImportJobResponse> {
  const payload = await cloud.resolveLocalImport(file);
  await applyImportToLocal(userId, payload);

  const { summary } = payload;
  const processedRecords =
    summary.shows + summary.episodesWatched + summary.movies + summary.favorites + summary.ratings + summary.lists;
  const now = new Date().toISOString();
  const job: ImportJobResponse = {
    id: crypto.randomUUID(),
    status: summary.unresolved > 0 ? 'COMPLETED_WITH_ERRORS' : 'COMPLETED',
    sourceFormat: null,
    fileName: file.name,
    totalRecords: processedRecords + summary.unresolved,
    processedRecords,
    unresolvedRecords: summary.unresolved,
    startedAt: now,
    completedAt: now,
    createdAt: now,
    summary,
  };
  const unresolvedRecords: ImportRecord[] = payload.unresolved.map((entry) => ({
    id: crypto.randomUUID(),
    rowNumber: null,
    resolutionNote: entry.reason,
    fileTag: '',
    title: entry.title,
    mediaType: entry.mediaType,
  }));

  saveImportJob(userId, { job, unresolvedRecords });
  return job;
}

export function uploadImport(file: File): Promise<ImportJobResponse> {
  return isLocal() ? localUpload(currentUserId(), file) : cloud.uploadImport(file);
}

export function getImportJob(id: string): Promise<ImportJobResponse> {
  if (!isLocal()) return cloud.getImportJob(id);
  const job = getImportJobLocal(currentUserId(), id);
  return job === null ? Promise.reject(jobNotFound()) : Promise.resolve(job);
}

export function listImportJobs(): Promise<ImportJobListResponse> {
  return isLocal() ? Promise.resolve(listImportJobsLocal(currentUserId())) : cloud.listImportJobs();
}

export function listImportRecords(
  jobId: string,
  params?: { status?: ImportRecordStatus; afterId?: string },
): Promise<ImportRecordListResponse> {
  if (!isLocal()) return cloud.listImportRecords(jobId, params);

  // Only UNRESOLVED records are kept locally (IGNORED is not a local outcome).
  const status = params?.status ?? 'UNRESOLVED';
  const all = status === 'UNRESOLVED' ? getUnresolvedRecordsLocal(currentUserId(), jobId) : [];
  const startIndex = params?.afterId === undefined ? 0 : all.findIndex((r) => r.id === params.afterId) + 1;
  const page = all.slice(startIndex, startIndex + DEFAULT_RECORDS_TAKE);
  const nextCursor = page.length === DEFAULT_RECORDS_TAKE ? (page[page.length - 1]?.id ?? null) : null;
  return Promise.resolve({ items: page, nextCursor });
}

export function retryImport(jobId: string): Promise<ImportJobResponse> {
  if (!isLocal()) return cloud.retryImport(jobId);
  // The original archive is not retained locally, so there is nothing to
  // re-run: return the finished job as-is (unknown id → 404, like the cloud).
  const job = getImportJobLocal(currentUserId(), jobId);
  return job === null ? Promise.reject(jobNotFound()) : Promise.resolve(job);
}

export function resolveImportRecord(jobId: string, recordId: string): Promise<ImportJobResponse> {
  if (!isLocal()) return cloud.resolveImportRecord(jobId, recordId);
  const job = resolveUnresolvedRecordLocal(currentUserId(), jobId, recordId);
  return job === null ? Promise.reject(jobNotFound()) : Promise.resolve(job);
}
