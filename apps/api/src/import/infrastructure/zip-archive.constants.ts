/**
 * Cumulative cap (bytes) on the TOTAL decompressed size of every entry in an
 * uploaded GDPR export archive, enforced by `ZipArchiveReader` BEFORE any
 * entry is materialized in memory (zip-bomb defense-in-depth). 500 MiB is
 * generous for a real TV Time export (a few MB of CSV in practice) while
 * still bounding worst-case memory use.
 */
export const MAX_DECOMPRESSED_BYTES = 500 * 1024 * 1024;
