/**
 * Deterministic content-hashing port for an uploaded GDPR export file — the
 * SHA-256 digest `CreateImportJobUseCase` uses as its idempotence key
 * (`ImportJob.fileChecksum`, `@@unique([userId, fileChecksum])` in
 * schema.prisma). Implemented by `Sha256FileHasher` (infrastructure).
 */
export interface FileHasherPort {
  sha256(data: Buffer): string;
}

/** DI token for `FileHasherPort` (an interface, erased at runtime). */
export const FILE_HASHER = Symbol('FILE_HASHER');
