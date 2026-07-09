/**
 * Cumulative cap (bytes) on the TOTAL decompressed size of every entry in an
 * uploaded GDPR export archive, enforced by `ZipArchiveReader` BEFORE any
 * entry is materialized in memory (zip-bomb defense-in-depth). 500 MiB is
 * generous for a real TV Time export (a few MB of CSV in practice) while
 * still bounding worst-case memory use.
 */
export const MAX_DECOMPRESSED_BYTES = 500 * 1024 * 1024;

/**
 * Cumulative cap on the TOTAL number of `ArchiveRow`s `readRelevantRows` will
 * return, summed across every whitelisted CSV file in the archive combined.
 * A real TV Time GDPR export sits at ~7161 episodes + ~188 series (a few
 * thousand rows in practice) — 200,000 leaves ~27x headroom while still
 * bounding the worst-case single Prisma `createMany` call
 * (anti-DoS-DB, reliability tech-debt item 1).
 */
export const MAX_IMPORT_ROWS = 200_000;
