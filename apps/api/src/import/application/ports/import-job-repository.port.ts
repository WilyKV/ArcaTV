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
  /**
   * Atomically creates the `ImportJob` AND its raw `ImportRecord` rows in a
   * SINGLE Prisma interactive transaction (T-b reliability fix, ADR-0010):
   * if the record insert fails, the job is NOT persisted (so no checksum is
   * registered and re-uploading the same file stays possible). Replaces the
   * former non-transactional `create` + `createManyRaw` pair in the create
   * flow.
   */
  createWithRecords(
    input: CreateImportJobInput,
    records: Array<{ rowNumber: number; rawPayload: unknown }>,
  ): Promise<ImportJobRecord>;
  findById(jobId: string, userId: string): Promise<ImportJobRecord | null>;
  findAllByUser(userId: string): Promise<ImportJobRecord[]>;
  /**
   * Conditional PENDING -> PROCESSING transition (anti-double-worker guard).
   * Returns `true` when this call actually won the transition (the row was
   * PENDING and is now PROCESSING with the supplied `startedAt`); returns
   * `false` as a pure no-op (nothing touched) when the row was not PENDING
   * (already PROCESSING or a terminal status).
   */
  markProcessing(jobId: string, startedAt: string): Promise<boolean>;
  finalize(jobId: string, input: FinalizeImportJobInput): Promise<void>;
  /**
   * Feature B (RETENTER): flips the job back to PENDING and clears
   * `completedAt`, so the scheduler re-processes it. Scoped ONLY by `jobId` —
   * the job was already resolved for the current user one layer up.
   */
  markPending(jobId: string): Promise<void>;
  /**
   * Recomputes `processedRecords` (count of RESOLVED records) and
   * `unresolvedRecords` (count of UNRESOLVED records) for the job from its
   * `ImportRecord` rows, persists them, and returns the computed values.
   * PENDING and IGNORED records are excluded from both counts. Scoped ONLY
   * by `jobId` — same isolation contract as `findByJobAndStatus`.
   */
  refreshCounters(jobId: string): Promise<{ processedRecords: number; unresolvedRecords: number }>;
  /**
   * Internal BOOT-TIME sweep across ALL users — returns every job still in
   * PENDING or PROCESSING (i.e. left mid-flight after a crash/restart), so
   * each can be re-enqueued. NEVER wired to an HTTP controller. Deliberately
   * NOT scoped by `userId` (a per-user boot sweep would defeat its purpose of
   * finding every stuck job) — a documented ADR-0009 exception: the `userId`
   * returned per row is immediately re-threaded back into the normal,
   * `userId`-scoped `execute()` path for that specific job before any further
   * repository call is made, so IDOR/BOLA isolation is upheld end-to-end.
   */
  findAllRunnable(): Promise<Array<{ id: string; userId: string }>>;
}

/** DI token for `ImportJobRepositoryPort` (an interface, erased at runtime). */
export const IMPORT_JOB_REPOSITORY = Symbol('IMPORT_JOB_REPOSITORY');
