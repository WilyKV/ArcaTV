import { z } from 'zod';

/**
 * Lifecycle status of an `ImportJob` (GDPR export ingestion). See §5 of
 * InitialPrompt.md — the import module itself (M1) is out of scope for M0;
 * this enum only fixes the vocabulary shared between the future API and web UI.
 */
export const ImportStatus = {
  PENDING: 'PENDING',
  PROCESSING: 'PROCESSING',
  COMPLETED: 'COMPLETED',
  COMPLETED_WITH_ERRORS: 'COMPLETED_WITH_ERRORS',
  FAILED: 'FAILED',
} as const;

export type ImportStatus = (typeof ImportStatus)[keyof typeof ImportStatus];

export const importStatusSchema = z.nativeEnum(ImportStatus);
