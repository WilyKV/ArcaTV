/**
 * Maximum accepted size (in bytes) for an uploaded GDPR export archive.
 * TV Time exports are, in practice, a few MB of CSV — 50 MiB leaves ample
 * headroom while keeping `Multer`'s built-in `LIMIT_FILE_SIZE` -> 413
 * mapping fast to exercise in tests (see import-http.e2e-spec.ts).
 */
export const MAX_IMPORT_FILE_SIZE_BYTES = 50 * 1024 * 1024;
