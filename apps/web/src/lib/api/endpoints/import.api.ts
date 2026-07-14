import {
  importJobListResponseSchema,
  importJobResponseSchema,
  importRecordListResponseSchema,
  resolveLocalImportResponseSchema,
  type ImportJobListResponse,
  type ImportJobResponse,
  type ImportRecordListResponse,
  type ImportRecordStatus,
  type ResolveLocalImportResponse,
} from '@arcatv/shared';

import { apiRequestParsed } from '../client.js';

export async function uploadImport(file: File): Promise<ImportJobResponse> {
  const formData = new FormData();
  formData.append('file', file);
  return apiRequestParsed(importJobResponseSchema, '/import', { auth: true, method: 'POST', body: formData });
}

/**
 * Local-First import: the server parses + resolves the archive against TMDB and
 * returns a tmdbId-keyed payload (persisting nothing user-scoped) for the
 * browser to write into its on-device stores. Used only on the local storage
 * path (see import.storage.ts).
 */
export async function resolveLocalImport(file: File): Promise<ResolveLocalImportResponse> {
  const formData = new FormData();
  formData.append('file', file);
  return apiRequestParsed(resolveLocalImportResponseSchema, '/import/resolve-local', {
    auth: true,
    method: 'POST',
    body: formData,
  });
}

export async function getImportJob(id: string): Promise<ImportJobResponse> {
  return apiRequestParsed(importJobResponseSchema, `/import/${id}`, { auth: true });
}

export async function listImportJobs(): Promise<ImportJobListResponse> {
  return apiRequestParsed(importJobListResponseSchema, '/import', { auth: true });
}

export async function listImportRecords(
  jobId: string,
  params?: { status?: ImportRecordStatus; afterId?: string },
): Promise<ImportRecordListResponse> {
  return apiRequestParsed(importRecordListResponseSchema, `/import/${jobId}/records`, {
    auth: true,
    query: { status: params?.status, afterId: params?.afterId },
  });
}

export async function retryImport(jobId: string): Promise<ImportJobResponse> {
  return apiRequestParsed(importJobResponseSchema, `/import/${jobId}/retry`, { auth: true, method: 'POST' });
}

export async function resolveImportRecord(jobId: string, recordId: string): Promise<ImportJobResponse> {
  return apiRequestParsed(importJobResponseSchema, `/import/${jobId}/records/${recordId}/resolve`, {
    auth: true,
    method: 'POST',
  });
}
