/**
 * Write-side port for persisting raw, unparsed `ImportRecord` rows linked to
 * an `ImportJob` — kept for audit/manual resolution (see schema.prisma's
 * doc comment on the `ImportRecord` model). Implemented by
 * `PrismaImportRepository` (infrastructure), alongside
 * `ImportJobRepositoryPort`.
 */
export interface ImportRecordRepositoryPort {
  createManyRaw(jobId: string, records: Array<{ rowNumber: number; rawPayload: unknown }>): Promise<void>;
}

/** DI token for `ImportRecordRepositoryPort` (an interface, erased at runtime). */
export const IMPORT_RECORD_REPOSITORY = Symbol('IMPORT_RECORD_REPOSITORY');
