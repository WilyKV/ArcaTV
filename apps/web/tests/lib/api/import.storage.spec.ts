/**
 * Import storage facade — Strategy dispatch between cloud and Local-First.
 * The cloud client, the apply step and the local job store are mocked; asserts
 * routing and the synthesized local job.
 */
import type { ResolveLocalImportResponse } from '@arcatv/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const cloudMocks = vi.hoisted(() => ({
  uploadImport: vi.fn(),
  getImportJob: vi.fn(),
  listImportJobs: vi.fn(),
  listImportRecords: vi.fn(),
  retryImport: vi.fn(),
  resolveImportRecord: vi.fn(),
  resolveLocalImport: vi.fn(),
}));
const applyMocks = vi.hoisted(() => ({ applyImportToLocal: vi.fn() }));
const storeMocks = vi.hoisted(() => ({
  saveImportJob: vi.fn(),
  listImportJobsLocal: vi.fn(),
  getImportJobLocal: vi.fn(),
  getUnresolvedRecordsLocal: vi.fn(),
  resolveUnresolvedRecordLocal: vi.fn(),
}));

vi.mock('../../../src/lib/api/endpoints/import.api.js', () => cloudMocks);
vi.mock('../../../src/lib/storage/local/apply-import-to-local.js', () => applyMocks);
vi.mock('../../../src/lib/storage/local/import-local-store.js', () => storeMocks);

import {
  getImportJob,
  listImportJobs,
  resolveImportRecord,
  uploadImport,
} from '../../../src/lib/api/endpoints/import.storage.js';
import { storageModeStore } from '../../../src/lib/storage/storage-mode.js';

const emptyPayload: ResolveLocalImportResponse = {
  summary: { shows: 1, episodesWatched: 2, movies: 0, favorites: 0, ratings: 0, lists: 0, unresolved: 1 },
  trackedShows: [],
  trackedMovies: [],
  episodeWatches: [],
  favorites: [],
  ratings: [],
  lists: [],
  unresolved: [{ title: 'X', mediaType: 'show', reason: 'nope' }],
};

function file(): File {
  return new File(['x'], 'export.zip', { type: 'application/zip' });
}

describe('import.storage facade', () => {
  beforeEach(() => storageModeStore.clear());
  afterEach(() => {
    vi.clearAllMocks();
    storageModeStore.clear();
  });

  it('cloud mode delegates upload to the cloud client', async () => {
    storageModeStore.set('cloud', 'u1');
    cloudMocks.uploadImport.mockResolvedValue({ id: 'job-1' });
    await uploadImport(file());
    expect(cloudMocks.uploadImport).toHaveBeenCalledTimes(1);
    expect(cloudMocks.resolveLocalImport).not.toHaveBeenCalled();
  });

  it('local mode resolves, applies and saves a synthesized COMPLETED_WITH_ERRORS job', async () => {
    storageModeStore.set('local', 'user-1');
    cloudMocks.resolveLocalImport.mockResolvedValue(emptyPayload);
    applyMocks.applyImportToLocal.mockResolvedValue(undefined);

    const job = await uploadImport(file());

    expect(cloudMocks.resolveLocalImport).toHaveBeenCalledTimes(1);
    expect(applyMocks.applyImportToLocal).toHaveBeenCalledWith('user-1', emptyPayload);
    expect(storeMocks.saveImportJob).toHaveBeenCalledTimes(1);
    expect(job.status).toBe('COMPLETED_WITH_ERRORS');
    expect(job.unresolvedRecords).toBe(1);
    expect(job.processedRecords).toBe(3); // shows(1) + episodesWatched(2)
    expect(job.summary).toEqual(emptyPayload.summary);
    expect(cloudMocks.uploadImport).not.toHaveBeenCalled();
  });

  it('local getImportJob returns the stored job or rejects 404', async () => {
    storageModeStore.set('local', 'user-1');
    storeMocks.getImportJobLocal.mockReturnValueOnce({ id: 'job-9' }).mockReturnValueOnce(null);

    await expect(getImportJob('job-9')).resolves.toEqual({ id: 'job-9' });
    await expect(getImportJob('missing')).rejects.toMatchObject({ status: 404 });
  });

  it('local listImportJobs reads from the local store', async () => {
    storageModeStore.set('local', 'user-1');
    storeMocks.listImportJobsLocal.mockReturnValue([{ id: 'job-1' }]);
    await expect(listImportJobs()).resolves.toEqual([{ id: 'job-1' }]);
    expect(cloudMocks.listImportJobs).not.toHaveBeenCalled();
  });

  it('cloud resolveImportRecord delegates to the cloud client', async () => {
    storageModeStore.set('cloud', 'u1');
    cloudMocks.resolveImportRecord.mockResolvedValue({ id: 'job-1', unresolvedRecords: 0 });

    await expect(resolveImportRecord('job-1', 'rec-1')).resolves.toMatchObject({ id: 'job-1' });
    expect(cloudMocks.resolveImportRecord).toHaveBeenCalledWith('job-1', 'rec-1');
    expect(storeMocks.resolveUnresolvedRecordLocal).not.toHaveBeenCalled();
  });

  it('local resolveImportRecord updates the local store, or rejects 404 when the record is unknown', async () => {
    storageModeStore.set('local', 'user-1');
    storeMocks.resolveUnresolvedRecordLocal
      .mockReturnValueOnce({ id: 'job-1', unresolvedRecords: 0 })
      .mockReturnValueOnce(null);

    await expect(resolveImportRecord('job-1', 'rec-1')).resolves.toMatchObject({ id: 'job-1' });
    expect(storeMocks.resolveUnresolvedRecordLocal).toHaveBeenCalledWith('user-1', 'job-1', 'rec-1');
    await expect(resolveImportRecord('job-1', 'missing')).rejects.toMatchObject({ status: 404 });
    expect(cloudMocks.resolveImportRecord).not.toHaveBeenCalled();
  });
});
