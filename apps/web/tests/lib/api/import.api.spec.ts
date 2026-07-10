/**
 * RED phase — M1 import, tranche T-g.2 (Module M1, front — couche endpoints).
 *
 * Production code under test does not exist yet:
 *   - src/lib/api/endpoints/import.api.ts
 *     (uploadImport, getImportJob, listImportJobs)
 *
 * Mocking strategy: mock the network layer directly via `mockFetch` (see
 * tests/helpers/fetch.ts), exactly like tests/lib/api/favorites.api.spec.ts.
 * Assertions read the recorded call log (`callLogFor`) to inspect the built
 * URL's pathname, the request method/body and the Authorization header, since
 * these three functions are expected to be thin wrappers around
 * `apiRequestParsed` (src/lib/api/endpoints/favorites.api.ts is the template).
 *
 * ────────────────────────────────────────────────────────────────────────
 * NOTE FOR THE GREEN-PHASE DEVELOPER — symbols these tests require
 * (src/lib/api/endpoints/import.api.ts):
 *
 *   export async function uploadImport(file: File): Promise<ImportJobResponse>
 *     → builds a `FormData`, appends the file under the field name `'file'`,
 *       then `apiRequestParsed(importJobResponseSchema, '/import',
 *         { auth: true, method: 'POST', body: formData })`.
 *       The client (src/lib/api/client.ts `buildInit`) already special-cases
 *       a `FormData` body — it must NOT set a `Content-Type` header itself so
 *       the browser can emit the multipart boundary — so the endpoint just
 *       hands the `FormData` through as `body`.
 *
 *   export async function getImportJob(id: string): Promise<ImportJobResponse>
 *     → `apiRequestParsed(importJobResponseSchema, `/import/${id}`,
 *         { auth: true })`.
 *
 *   export async function listImportJobs(): Promise<ImportJobListResponse>
 *     → `apiRequestParsed(importJobListResponseSchema, '/import',
 *         { auth: true })`. The list contract is a bare array
 *       (`importJobListResponseSchema = z.array(importJobResponseSchema)`),
 *       NOT an `{ items: [...] }` envelope.
 * ────────────────────────────────────────────────────────────────────────
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ImportJobListResponse, ImportJobResponse } from '@bingelog/shared';

import { getImportJob, listImportJobs, uploadImport } from '../../../src/lib/api/endpoints/import.api.js';
import { ApiError } from '../../../src/lib/api/errors.js';
import { tokenStore } from '../../../src/lib/auth/token-store.js';
import { getRequestHeader, jsonResponse, mockFetch, problemResponse } from '../../helpers/fetch.js';

const IMPORT_JOB_ID = '33333333-3333-4333-8333-333333333333';

const sampleJob: ImportJobResponse = {
  id: IMPORT_JOB_ID,
  status: 'PENDING',
  sourceFormat: null,
  fileName: 'tvtime-export.zip',
  totalRecords: null,
  processedRecords: 0,
  unresolvedRecords: 0,
  startedAt: null,
  completedAt: null,
  createdAt: new Date().toISOString(),
};

const completedJob: ImportJobResponse = {
  id: '44444444-4444-4444-8444-444444444444',
  status: 'COMPLETED',
  sourceFormat: 'tvtime-gdpr',
  fileName: 'tvtime-export.zip',
  totalRecords: 120,
  processedRecords: 120,
  unresolvedRecords: 0,
  startedAt: new Date().toISOString(),
  completedAt: new Date().toISOString(),
  createdAt: new Date().toISOString(),
  summary: {
    shows: 10,
    episodesWatched: 90,
    movies: 5,
    favorites: 3,
    ratings: 8,
    lists: 2,
    unresolved: 0,
  },
};

const sampleList: ImportJobListResponse = [completedJob, sampleJob];

function zipFile(name = 'tvtime-export.zip'): File {
  return new File(['PK fake zip bytes'], name, { type: 'application/zip' });
}

describe('import.api', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    tokenStore.clear();
  });

  describe('uploadImport', () => {
    it('should POST /import with a multipart FormData body carrying the file under the "file" field', async () => {
      const { callLogFor } = mockFetch({ 'POST /import': jsonResponse(202, sampleJob) });
      const file = zipFile();

      await uploadImport(file);

      const [call] = callLogFor('POST /import');
      expect(call).toBeDefined();
      const url = new URL(call!.url);
      expect(url.pathname).toContain('/import');
      expect(call!.init?.method).toBe('POST');
      expect(call!.init?.body).toBeInstanceOf(FormData);
      const body = call!.init?.body as FormData;
      const uploaded = body.get('file');
      expect(uploaded).toBeInstanceOf(File);
      expect((uploaded as File).name).toBe('tvtime-export.zip');
      expect(uploaded).toBe(file);
    });

    it('should include the Authorization Bearer header using the stored access token', async () => {
      tokenStore.set('test-token-123');
      const { callLogFor } = mockFetch({ 'POST /import': jsonResponse(202, sampleJob) });

      await uploadImport(zipFile());

      const [call] = callLogFor('POST /import');
      expect(getRequestHeader(call!.init, 'Authorization')).toBe('Bearer test-token-123');
    });

    it('should return the parsed ImportJobResponse when the server accepts the upload (202)', async () => {
      mockFetch({ 'POST /import': jsonResponse(202, sampleJob) });

      const result = await uploadImport(zipFile());

      expect(result).toEqual(sampleJob);
    });

    it('should throw an ApiError when the upload is rejected (e.g. 413 payload too large)', async () => {
      mockFetch({ 'POST /import': problemResponse(413, { title: 'Payload Too Large' }) });

      await expect(uploadImport(zipFile())).rejects.toBeInstanceOf(ApiError);
    });

    it('should reject when the 202 response body does not satisfy importJobResponseSchema', async () => {
      // Missing required fields (only `id`) → schema.parse must throw.
      mockFetch({ 'POST /import': jsonResponse(202, { id: IMPORT_JOB_ID }) });

      await expect(uploadImport(zipFile())).rejects.toThrow();
    });
  });

  describe('getImportJob', () => {
    it('should call GET /import/:id with the given id in the path', async () => {
      const { callLogFor } = mockFetch({ [`GET /import/${IMPORT_JOB_ID}`]: jsonResponse(200, sampleJob) });

      await getImportJob(IMPORT_JOB_ID);

      const [call] = callLogFor(`GET /import/${IMPORT_JOB_ID}`);
      expect(call).toBeDefined();
      const url = new URL(call!.url);
      expect(url.pathname).toContain(`/import/${IMPORT_JOB_ID}`);
      expect(call!.init?.method ?? 'GET').toBe('GET');
    });

    it('should include the Authorization Bearer header using the stored access token', async () => {
      tokenStore.set('test-token-123');
      const { callLogFor } = mockFetch({ [`GET /import/${IMPORT_JOB_ID}`]: jsonResponse(200, sampleJob) });

      await getImportJob(IMPORT_JOB_ID);

      const [call] = callLogFor(`GET /import/${IMPORT_JOB_ID}`);
      expect(getRequestHeader(call!.init, 'Authorization')).toBe('Bearer test-token-123');
    });

    it('should return the parsed ImportJobResponse when the request succeeds', async () => {
      mockFetch({ [`GET /import/${completedJob.id}`]: jsonResponse(200, completedJob) });

      const result = await getImportJob(completedJob.id);

      expect(result).toEqual(completedJob);
    });

    it('should throw an ApiError carrying the IMPORT_JOB_NOT_FOUND code when the job does not exist (404)', async () => {
      mockFetch({
        [`GET /import/${IMPORT_JOB_ID}`]: problemResponse(404, {
          title: 'Not Found',
          code: 'IMPORT_JOB_NOT_FOUND',
        }),
      });

      await expect(getImportJob(IMPORT_JOB_ID)).rejects.toMatchObject({ code: 'IMPORT_JOB_NOT_FOUND' });
    });

    it('should reject when the response body does not satisfy importJobResponseSchema', async () => {
      mockFetch({ [`GET /import/${IMPORT_JOB_ID}`]: jsonResponse(200, { id: IMPORT_JOB_ID, status: 'BOGUS' }) });

      await expect(getImportJob(IMPORT_JOB_ID)).rejects.toThrow();
    });
  });

  describe('listImportJobs', () => {
    it('should call GET /import', async () => {
      const { callLogFor } = mockFetch({ 'GET /import': jsonResponse(200, sampleList) });

      await listImportJobs();

      const [call] = callLogFor('GET /import');
      expect(call).toBeDefined();
      const url = new URL(call!.url);
      expect(url.pathname).toContain('/import');
      expect(call!.init?.method ?? 'GET').toBe('GET');
    });

    it('should include the Authorization Bearer header using the stored access token', async () => {
      tokenStore.set('test-token-123');
      const { callLogFor } = mockFetch({ 'GET /import': jsonResponse(200, sampleList) });

      await listImportJobs();

      const [call] = callLogFor('GET /import');
      expect(getRequestHeader(call!.init, 'Authorization')).toBe('Bearer test-token-123');
    });

    it('should return the parsed bare array of ImportJobResponse when the request succeeds', async () => {
      mockFetch({ 'GET /import': jsonResponse(200, sampleList) });

      const result = await listImportJobs();

      expect(result).toEqual(sampleList);
      expect(Array.isArray(result)).toBe(true);
    });

    it('should return an empty array when the user has no import jobs', async () => {
      mockFetch({ 'GET /import': jsonResponse(200, []) });

      const result = await listImportJobs();

      expect(result).toEqual([]);
    });

    it('should throw an ApiError when the request fails', async () => {
      mockFetch({ 'GET /import': problemResponse(500, { title: 'Internal Server Error' }) });

      await expect(listImportJobs()).rejects.toBeInstanceOf(ApiError);
    });

    it('should reject when the response body is not an array of valid jobs', async () => {
      mockFetch({ 'GET /import': jsonResponse(200, { items: [sampleJob] }) });

      await expect(listImportJobs()).rejects.toThrow();
    });
  });
});
