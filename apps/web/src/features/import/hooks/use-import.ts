import { useMutation, useQuery, useQueryClient, type UseMutationResult, type UseQueryResult } from '@tanstack/react-query';

import type {
  ImportJobListResponse,
  ImportJobResponse,
  ImportRecordListResponse,
  ImportRecordStatus,
} from '@arcatv/shared';

import {
  getImportJob,
  listImportJobs,
  listImportRecords,
  resolveImportRecord,
  retryImport,
  uploadImport,
} from '../../../lib/api/endpoints/import.storage.js';
import { IMPORT_POLL_INTERVAL_MS, isImportTerminal } from '../import.constants.js';

export function useImportJobs(): UseQueryResult<ImportJobListResponse> {
  return useQuery({ queryKey: ['import', 'jobs'], queryFn: listImportJobs });
}

export function useImportJob(importJobId: string | undefined): UseQueryResult<ImportJobResponse> {
  return useQuery({
    queryKey: ['import', 'job', importJobId],
    queryFn: () => getImportJob(importJobId as string),
    enabled: importJobId !== undefined,
    refetchInterval: (query) => {
      if (query.state.status === 'error') return false;
      const data = query.state.data;
      if (data === undefined) return IMPORT_POLL_INTERVAL_MS;
      return isImportTerminal(data.status) ? false : IMPORT_POLL_INTERVAL_MS;
    },
  });
}

export function useUploadImport(): UseMutationResult<ImportJobResponse, Error, File> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (file: File) => uploadImport(file),
    onSuccess: (job) => {
      queryClient.setQueryData(['import', 'job', job.id], job);
      void queryClient.invalidateQueries({ queryKey: ['import', 'jobs'] });
    },
  });
}

export function useImportRecords(
  jobId: string | undefined,
  params?: { status?: ImportRecordStatus; afterId?: string },
): UseQueryResult<ImportRecordListResponse> {
  return useQuery({
    queryKey: ['import', 'records', jobId, params?.status ?? 'UNRESOLVED'],
    queryFn: () => listImportRecords(jobId as string, params),
    enabled: jobId !== undefined,
  });
}

export function useRetryImport(): UseMutationResult<ImportJobResponse, Error, string> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (jobId: string) => retryImport(jobId),
    onSuccess: (job) => {
      queryClient.setQueryData(['import', 'job', job.id], job);
      void queryClient.invalidateQueries({ queryKey: ['import', 'jobs'] });
      void queryClient.invalidateQueries({ queryKey: ['import', 'records', job.id] });
    },
  });
}

export function useResolveImportRecord(): UseMutationResult<
  ImportJobResponse,
  Error,
  { jobId: string; recordId: string }
> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ jobId, recordId }: { jobId: string; recordId: string }) => resolveImportRecord(jobId, recordId),
    onSuccess: (job) => {
      queryClient.setQueryData(['import', 'job', job.id], job);
      void queryClient.invalidateQueries({ queryKey: ['import', 'jobs'] });
      void queryClient.invalidateQueries({ queryKey: ['import', 'records', job.id] });
    },
  });
}
