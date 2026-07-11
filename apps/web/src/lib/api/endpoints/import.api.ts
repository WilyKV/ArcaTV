import {
  importJobListResponseSchema,
  importJobResponseSchema,
  importRecordListResponseSchema,
  type ImportJobListResponse,
  type ImportJobResponse,
  type ImportRecordListResponse,
  type ImportRecordStatus,
} from '@bingelog/shared';

import { apiRequestParsed } from '../client.js';

export async function uploadImport(file: File): Promise<ImportJobResponse> {
  const formData = new FormData();
  formData.append('file', file);
  return apiRequestParsed(importJobResponseSchema, '/import', { auth: true, method: 'POST', body: formData });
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
