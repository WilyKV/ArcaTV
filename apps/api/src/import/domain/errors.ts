/**
 * Domain error vocabulary for the `import` module — mirrors
 * apps/api/src/tracking/domain/errors.ts: a stable, machine-readable `code`
 * and an explicit `this.name`. The constructor never takes caller-supplied
 * input (anti-enumeration, OWASP A01): the "not found" response is always
 * byte-for-byte identical whether the job truly doesn't exist or belongs to
 * a different user.
 */

export class ImportJobNotFoundError extends Error {
  readonly code = 'IMPORT_JOB_NOT_FOUND';

  constructor() {
    super('No import job was found.');
    this.name = 'ImportJobNotFoundError';
  }
}

/**
 * Raised when an uploaded archive's cumulative decompressed size exceeds
 * `MAX_DECOMPRESSED_BYTES` (zip-bomb defense) — see
 * infrastructure/zip-archive.reader.ts. No caller-supplied input, same
 * anti-enumeration shape as `ImportJobNotFoundError`.
 */
export class ImportArchiveTooLargeError extends Error {
  readonly code = 'IMPORT_ARCHIVE_TOO_LARGE';

  constructor() {
    super('The archive is too large once decompressed.');
    this.name = 'ImportArchiveTooLargeError';
  }
}

/**
 * Raised when an uploaded archive cannot be parsed as a valid ZIP (garbage
 * bytes, truncated/corrupted file) — see infrastructure/zip-archive.reader.ts.
 * No caller-supplied input, same anti-enumeration shape as
 * `ImportJobNotFoundError`.
 */
export class ImportArchiveUnreadableError extends Error {
  readonly code = 'IMPORT_ARCHIVE_UNREADABLE';

  constructor() {
    super('The archive could not be read as a valid ZIP file.');
    this.name = 'ImportArchiveUnreadableError';
  }
}

/**
 * Raised when a retry is requested (RETENTER unresolved records) while the
 * import job is still PENDING or PROCESSING — the request conflicts with the
 * job's current state (HTTP 409). No caller-supplied input, same
 * anti-enumeration shape as `ImportJobNotFoundError`.
 */
export class ImportJobProcessingError extends Error {
  readonly code = 'IMPORT_JOB_PROCESSING';

  constructor() {
    super('The import job is still being processed.');
    this.name = 'ImportJobProcessingError';
  }
}

/**
 * Raised by `mapTvTimeStatusToTrackStatus` when a TV Time follow-status
 * string is not one of the three known values ('following' | 'archived' |
 * 'for-later') — see domain/tvtime-status-to-track-status.ts. No
 * caller-supplied input, same anti-enumeration shape as
 * `ImportJobNotFoundError`.
 */
export class UnknownTvTimeFollowStatusError extends Error {
  readonly code = 'UNKNOWN_TVTIME_FOLLOW_STATUS';

  constructor() {
    super('Unrecognized TV Time follow status.');
    this.name = 'UnknownTvTimeFollowStatusError';
  }
}
