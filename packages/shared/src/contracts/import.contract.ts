import { z } from 'zod';

import { importStatusSchema as importStatusEnumSchema } from '../enums/import-status.enum.js';

/**
 * Contract for Module M1 (GDPR import) — tranche T-b core. `ImportJob` wire
 * response + its lifecycle status, re-exported/aligned with the
 * `ImportStatus` vocabulary already fixed in
 * `packages/shared/src/enums/import-status.enum.ts` (M0-T6 bookkeeping):
 * same five literals, re-exposed here as a plain `z.enum` so this contract
 * module is self-contained and reads the same way as every sibling contract.
 *
 * Decisions mirrored from every sibling contract in this package:
 *  - `.strict()` at every object level, so an accidental extra/leaked field
 *    (e.g. `userId`) fails validation instead of silently shipping to the
 *    client.
 *  - `sourceFormat`/`fileName`/`totalRecords`/`startedAt`/`completedAt` are
 *    nullable (not optional) — always present, `null` until the job reaches
 *    the point that fills them in. `status`, `processedRecords`,
 *    `unresolvedRecords`, `createdAt` and `id` are never nullable.
 *  - `summary` is optional (only attached once the job actually has counts
 *    to report), delegating to `importSummarySchema` for its own shape.
 */

export const importStatusSchema = importStatusEnumSchema;
export type ImportStatus = z.infer<typeof importStatusSchema>;

export const importSummarySchema = z
  .object({
    shows: z.number().int().nonnegative(),
    episodesWatched: z.number().int().nonnegative(),
    movies: z.number().int().nonnegative(),
    favorites: z.number().int().nonnegative(),
    ratings: z.number().int().nonnegative(),
    lists: z.number().int().nonnegative(),
    unresolved: z.number().int().nonnegative(),
  })
  .strict();

export type ImportSummary = z.infer<typeof importSummarySchema>;

export const importJobResponseSchema = z
  .object({
    id: z.string().uuid(),
    status: importStatusSchema,
    sourceFormat: z.string().nullable(),
    fileName: z.string().nullable(),
    totalRecords: z.number().int().nullable(),
    processedRecords: z.number().int(),
    unresolvedRecords: z.number().int(),
    startedAt: z.string().datetime().nullable(),
    completedAt: z.string().datetime().nullable(),
    createdAt: z.string().datetime(),
    summary: importSummarySchema.optional(),
  })
  .strict();

export type ImportJobResponse = z.infer<typeof importJobResponseSchema>;

export const importJobListResponseSchema = z.array(importJobResponseSchema);

export type ImportJobListResponse = z.infer<typeof importJobListResponseSchema>;

export const importJobIdParamSchema = z
  .object({
    importJobId: z.string().uuid(),
  })
  .strict();

export type ImportJobIdParam = z.infer<typeof importJobIdParamSchema>;
