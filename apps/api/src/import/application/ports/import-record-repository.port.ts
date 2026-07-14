/** Mirrors the `ImportRecordStatus` enum (schema.prisma). */
export type ImportRecordStatus = 'PENDING' | 'RESOLVED' | 'UNRESOLVED' | 'IGNORED';

/**
 * Internal (repository-return) shape of an `ImportRecord` row, scoped to the
 * fields `findByJobAndStatus` callers need to drive resolution.
 *
 * `createdAt` is REQUIRED and populated by
 * `PrismaImportRepository.findByJobAndStatus` from the `ImportRecord` row's
 * own DB-stamped `createdAt` audit timestamp (ISO 8601 string). It backs
 * `ProcessImportJobUseCase`'s `watchedAt` fallback: when a watched-episode
 * item's CSV `created_at` column is missing/unparseable, the use-case falls
 * back to this field instead of throwing.
 */
export interface ImportRecordRow {
  id: string;
  rowNumber: number | null;
  rawPayload: unknown;
  createdAt: string;
  /**
   * The persisted manual-resolution note for this record (Feature B — VOIR).
   * `null` when no note is attached yet. Purely additive:
   * `ProcessImportJobUseCase` does not read it.
   */
  resolutionNote: string | null;
}

/**
 * Write-side port for persisting raw, unparsed `ImportRecord` rows linked to
 * an `ImportJob` — kept for audit/manual resolution (see schema.prisma's
 * doc comment on the `ImportRecord` model). Implemented by
 * `PrismaImportRepository` (infrastructure), alongside
 * `ImportJobRepositoryPort`.
 */
export interface ImportRecordRepositoryPort {
  createManyRaw(jobId: string, records: Array<{ rowNumber: number; rawPayload: unknown }>): Promise<void>;
  /**
   * Scoped ONLY by `jobId`, not `userId` — by the time this is called, the
   * job has already been resolved for the current user via
   * `ImportJobRepositoryPort.findById(jobId, userId)` one layer up.
   *
   * `options` enables bounded, cursor-based ("keyset") pagination ordered by
   * `id ASC` (the PK is a UUIDv7 — monotonically increasing by creation
   * order, so ordering by `id` is both stable AND chronological). Omitting
   * `options` entirely preserves the unbounded, retro-compatible behavior.
   * Once supplied, `take` is required; `afterId` (when present) excludes
   * every row with `id <= afterId`, letting a caller resume exactly where a
   * previous page left off, robust to sibling rows changing status between
   * page fetches.
   */
  findByJobAndStatus(
    jobId: string,
    status: ImportRecordStatus,
    options?: { afterId?: string; take: number },
  ): Promise<ImportRecordRow[]>;
  updateStatus(recordId: string, status: ImportRecordStatus, resolutionNote: string | null): Promise<void>;
  /**
   * Feature: mark a SINGLE unresolved record as manually RESOLVED (the user
   * re-added it by hand). Scoped by BOTH `jobId` AND `recordId` (and only flips
   * an `UNRESOLVED` row), so a record can never be resolved across job/user
   * boundaries — the caller has already verified the job belongs to the user
   * via `ImportJobRepositoryPort.findById(jobId, userId)`. Returns the number of
   * rows changed (0 when the record isn't an unresolved row of this job:
   * unknown id, wrong job, or already resolved).
   */
  resolveUnresolvedRecord(jobId: string, recordId: string, resolutionNote: string | null): Promise<number>;
  /**
   * Feature B (RETENTER): flips every UNRESOLVED record of the job back to
   * PENDING and clears its `resolutionNote`, so the resumable pipeline
   * re-processes them. Returns the number of rows reset. Scoped ONLY by
   * `jobId` — the job was already resolved for the current user one layer up.
   */
  resetUnresolvedToPending(jobId: string): Promise<number>;
}

/** DI token for `ImportRecordRepositoryPort` (an interface, erased at runtime). */
export const IMPORT_RECORD_REPOSITORY = Symbol('IMPORT_RECORD_REPOSITORY');
