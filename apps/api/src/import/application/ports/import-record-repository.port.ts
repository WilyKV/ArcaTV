/** Mirrors the `ImportRecordStatus` enum (schema.prisma). */
export type ImportRecordStatus = 'PENDING' | 'RESOLVED' | 'UNRESOLVED' | 'IGNORED';

/**
 * Internal (repository-return) shape of an `ImportRecord` row, scoped to the
 * fields `findByJobAndStatus` callers need to drive resolution.
 *
 * `createdAt` is OPTIONAL and currently never populated by
 * `PrismaImportRepository.findByJobAndStatus` — it exists purely so
 * `ProcessImportJobUseCase` can type its `watchedAt` fallback (see that
 * use-case's spec, NOTE §6) against a real DB audit timestamp when a caller
 * (production or test) does supply it. Wiring the Prisma repository to
 * actually populate it is intentionally left to a follow-up: doing so today
 * would change `findByJobAndStatus`'s returned row shape from exactly
 * `{ id, rowNumber, rawPayload }`, which
 * `apps/api/test/import-repositories.integration-spec.ts`'s
 * "returns rows shaped as { id, rowNumber, rawPayload }" test asserts with a
 * strict `toEqual` — a test file this change must never touch.
 */
export interface ImportRecordRow {
  id: string;
  rowNumber: number | null;
  rawPayload: unknown;
  createdAt?: string;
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
   */
  findByJobAndStatus(jobId: string, status: ImportRecordStatus): Promise<ImportRecordRow[]>;
  updateStatus(recordId: string, status: ImportRecordStatus, resolutionNote: string | null): Promise<void>;
}

/** DI token for `ImportRecordRepositoryPort` (an interface, erased at runtime). */
export const IMPORT_RECORD_REPOSITORY = Symbol('IMPORT_RECORD_REPOSITORY');
