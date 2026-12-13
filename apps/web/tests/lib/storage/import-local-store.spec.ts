import type { ImportJobResponse, ImportRecord } from '@arcatv/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  getUnresolvedRecordsLocal,
  resolveUnresolvedRecordLocal,
  saveImportJob,
} from '../../../src/lib/storage/local/import-local-store.js';

const USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function record(id: string): ImportRecord {
  return { id, rowNumber: null, resolutionNote: 'nope', fileTag: '', title: `Title ${id}`, mediaType: 'show' };
}

function job(overrides: Partial<ImportJobResponse> = {}): ImportJobResponse {
  return {
    id: 'job-1',
    status: 'COMPLETED_WITH_ERRORS',
    sourceFormat: null,
    fileName: 'export.zip',
    totalRecords: 5,
    processedRecords: 3,
    unresolvedRecords: 2,
    startedAt: null,
    completedAt: null,
    createdAt: new Date().toISOString(),
    summary: { shows: 3, episodesWatched: 0, movies: 0, favorites: 0, ratings: 0, lists: 0, unresolved: 2 },
    ...overrides,
  };
}

describe('resolveUnresolvedRecordLocal', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('removes the record, decrements the count and bumps processed', () => {
    saveImportJob(USER, { job: job(), unresolvedRecords: [record('r1'), record('r2')] });

    const updated = resolveUnresolvedRecordLocal(USER, 'job-1', 'r1');

    expect(updated?.unresolvedRecords).toBe(1);
    expect(updated?.processedRecords).toBe(4);
    expect(updated?.status).toBe('COMPLETED_WITH_ERRORS');
    expect(getUnresolvedRecordsLocal(USER, 'job-1').map((r) => r.id)).toEqual(['r2']);
  });

  it('flips COMPLETED_WITH_ERRORS to COMPLETED once nothing is left unresolved', () => {
    saveImportJob(USER, { job: job({ unresolvedRecords: 1 }), unresolvedRecords: [record('r1')] });

    const updated = resolveUnresolvedRecordLocal(USER, 'job-1', 'r1');

    expect(updated?.unresolvedRecords).toBe(0);
    expect(updated?.status).toBe('COMPLETED');
    expect(getUnresolvedRecordsLocal(USER, 'job-1')).toEqual([]);
  });

  it('returns null for an unknown job or record', () => {
    saveImportJob(USER, { job: job(), unresolvedRecords: [record('r1')] });

    expect(resolveUnresolvedRecordLocal(USER, 'missing-job', 'r1')).toBeNull();
    expect(resolveUnresolvedRecordLocal(USER, 'job-1', 'missing-record')).toBeNull();
  });
});
