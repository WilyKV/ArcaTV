import {
  importJobListResponseSchema,
  importJobResponseSchema,
  type ImportJobListResponse,
  type ImportJobResponse,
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
