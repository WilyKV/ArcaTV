/**
 * Internal (repository-return) shape of an `ImportJob` row — dates are
 * plain ISO strings here (not `Date`), matching every other module's
 * application-layer record shape (e.g. `TrackedItemRecord`) so the
 * application layer never depends on Prisma's own types.
 */
export interface ImportJobRecord {
  id: string;
  userId: string;
  status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'COMPLETED_WITH_ERRORS' | 'FAILED';
  sourceFormat: string | null;
  fileName: string | null;
  fileChecksum: string | null;
  totalRecords: number | null;
  processedRecords: number;
  unresolvedRecords: number;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface CreateImportJobInput {
  userId: string;
  status: ImportJobRecord['status'];
  sourceFormat: string;
  fileName: string;
  fileChecksum: string;
  totalRecords: number;
}

/**
 * Write/read port for `ImportJob` bookkeeping rows. Implemented by
 * `PrismaImportRepository` (infrastructure), which also implements
 * `ImportRecordRepositoryPort` — one class for the whole `import` module,
 * mirroring `PrismaTrackingRepository`/`PrismaFavoritesRepository`.
 */
export interface FinalizeImportJobInput {
  status: 'COMPLETED' | 'COMPLETED_WITH_ERRORS';
  processedRecords: number;
  unresolvedRecords: number;
  completedAt: string;
}

export interface ImportJobRepositoryPort {
  findByChecksum(userId: string, checksum: string): Promise<ImportJobRecord | null>;
  create(input: CreateImportJobInput): Promise<ImportJobRecord>;
  findById(jobId: string, userId: string): Promise<ImportJobRecord | null>;
  findAllByUser(userId: string): Promise<ImportJobRecord[]>;
  markProcessing(jobId: string, startedAt: string): Promise<void>;
  finalize(jobId: string, input: FinalizeImportJobInput): Promise<void>;
}

/** DI token for `ImportJobRepositoryPort` (an interface, erased at runtime). */
export const IMPORT_JOB_REPOSITORY = Symbol('IMPORT_JOB_REPOSITORY');
