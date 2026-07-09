/**
 * Maximum accepted size (in bytes) for an uploaded GDPR export archive.
 * TV Time exports are, in practice, a few MB of CSV — 50 MiB leaves ample
 * headroom while keeping `Multer`'s built-in `LIMIT_FILE_SIZE` -> 413
 * mapping fast to exercise in tests (see import-http.e2e-spec.ts).
 */
export const MAX_IMPORT_FILE_SIZE_BYTES = 50 * 1024 * 1024;

/**
 * Maximum length (UTF-16 code units) an uploaded file's `originalname` is
 * allowed to retain before being truncated (never rejected — see
 * import.controller.ts's `uploadImport` doc comment). A conventional
 * filesystem-safe filename length bound (ext4/NTFS/APFS component limits all
 * sit at or above this), generous for any real TV Time export filename while
 * bounding worst-case storage/response-payload size (reliability tech-debt
 * item 2, defense-in-depth).
 */
export const MAX_IMPORT_FILE_NAME_LENGTH = 255;
