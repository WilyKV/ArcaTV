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

/**
 * Feature B (VOIR + RETENTER unresolved records).
 *
 * Full `ImportRecord` lifecycle status (mirrors the API-side
 * `ImportRecordStatus` union in
 * apps/api/src/import/application/ports/import-record-repository.port.ts).
 */
export const importRecordStatusSchema = z.enum(['PENDING', 'RESOLVED', 'UNRESOLVED', 'IGNORED']);

export type ImportRecordStatus = z.infer<typeof importRecordStatusSchema>;

/**
 * One record row on the wire — the manual-resolution UI view. The shape is
 * deliberately NOT `ImportRecordRow` (the internal repo type): `rawPayload`/
 * `createdAt` are dropped, `fileTag` is projected out of `rawPayload.fileTag`,
 * and `resolutionNote` is surfaced.
 */
export const importRecordSchema = z
  .object({
    id: z.string().uuid(),
    rowNumber: z.number().int().nullable(),
    resolutionNote: z.string().nullable(),
    fileTag: z.string(),
    /**
     * The human-readable title parsed out of the record's raw CSV columns
     * (series/movie/show name), so the failures UI can show the real title
     * instead of an opaque id. `null` when no title column is present.
     */
    title: z.string().nullable(),
    /**
     * A hint for the "search by title" retry proposal: whether this record is
     * a show or a movie (derived from which title column matched). `null` when
     * it can't be determined (e.g. list rows).
     */
    mediaType: z.enum(['show', 'movie']).nullable(),
  })
  .strict();

export type ImportRecord = z.infer<typeof importRecordSchema>;

/**
 * Keyset-paginated envelope: `nextCursor` is the id of the last item when a
 * full page was returned, else null (opaque cursor — a bare `z.string()`, NOT
 * `.uuid()`, so the schema never over-constrains the cursor contract).
 */
export const importRecordListResponseSchema = z
  .object({
    items: z.array(importRecordSchema),
    nextCursor: z.string().nullable(),
  })
  .strict();

export type ImportRecordListResponse = z.infer<typeof importRecordListResponseSchema>;

/**
 * Query for GET /import/:id/records. `status` is RESTRICTED to the two
 * user-actionable states (UNRESOLVED default, IGNORED). `take` is bounded
 * (default 50, max 200), same rationale as `libraryQuerySchema.pageSize`;
 * `z.coerce`-d because HTTP query params always arrive as strings.
 */
export const importRecordsQuerySchema = z
  .object({
    status: z.enum(['UNRESOLVED', 'IGNORED']).default('UNRESOLVED'),
    afterId: z.string().uuid().optional(),
    take: z.coerce.number().int().positive().max(200).default(50),
  })
  .strict();

export type ImportRecordsQuery = z.infer<typeof importRecordsQuerySchema>;
