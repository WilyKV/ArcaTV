import { describe, expect, it } from 'vitest';

import {
  importJobListResponseSchema,
  importJobResponseSchema,
  importRecordListResponseSchema,
  importRecordSchema,
  importRecordStatusSchema,
  importRecordsQuerySchema,
  importStatusSchema,
  importSummarySchema,
  type ImportJobListResponse,
  type ImportJobResponse,
  type ImportRecord,
  type ImportRecordListResponse,
  type ImportRecordsQuery,
  type ImportSummary,
} from '../src/contracts/import.contract.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * RED-phase contract spec for Module M1 (GDPR import), tranche T-b core.
 * `packages/shared/src/contracts/import.contract.ts` does not exist yet —
 * every test below fails on the import line until it is created (and
 * re-exported from `packages/shared/src/contracts/index.ts`, following the
 * existing `export * from './xxx.contract.js';` pattern, plus surfaced from
 * `packages/shared/src/index.ts` the same way every other contract module
 * is).
 *
 * Expected contract:
 *
 *   export const importStatusSchema = z.enum([
 *     'PENDING', 'PROCESSING', 'COMPLETED', 'COMPLETED_WITH_ERRORS', 'FAILED',
 *   ]);
 *   export type ImportStatus = z.infer<typeof importStatusSchema>;
 *
 *   export const importSummarySchema = z.object({
 *     shows: z.number().int().nonnegative(),
 *     episodesWatched: z.number().int().nonnegative(),
 *     movies: z.number().int().nonnegative(),
 *     favorites: z.number().int().nonnegative(),
 *     ratings: z.number().int().nonnegative(),
 *     lists: z.number().int().nonnegative(),
 *     unresolved: z.number().int().nonnegative(),
 *   }).strict();
 *   export type ImportSummary = z.infer<typeof importSummarySchema>;
 *
 *   export const importJobResponseSchema = z.object({
 *     id: z.string().uuid(),
 *     status: importStatusSchema,
 *     sourceFormat: z.string().nullable(),
 *     fileName: z.string().nullable(),
 *     totalRecords: z.number().int().nullable(),
 *     processedRecords: z.number().int(),
 *     unresolvedRecords: z.number().int(),
 *     startedAt: z.string().datetime().nullable(),
 *     completedAt: z.string().datetime().nullable(),
 *     createdAt: z.string().datetime(),
 *     summary: importSummarySchema.optional(),
 *   }).strict();
 *   export type ImportJobResponse = z.infer<typeof importJobResponseSchema>;
 *
 * Note: `packages/shared/src/enums/import-status.enum.ts` already exports an
 * `ImportStatus` const object + `importStatusSchema = z.nativeEnum(ImportStatus)`
 * from a prior tranche (M0-T6 bookkeeping). The GREEN implementation may
 * either re-export that existing schema/type from `import.contract.ts`, or
 * declare an equivalent `z.enum([...])` — this spec only asserts on the
 * *behavior* (accepted/rejected values), not on which underlying zod
 * primitive backs it, so either approach satisfies it as long as the five
 * literals below are exactly the accepted set.
 * ============================================================================
 */

const VALID_UUID = '018f5e3a-9c3e-7c3a-9c3e-9c3e9c3e9c3e';

describe('importStatusSchema', () => {
  it.each(['PENDING', 'PROCESSING', 'COMPLETED', 'COMPLETED_WITH_ERRORS', 'FAILED'])(
    'accepts "%s"',
    (status) => {
      expect(importStatusSchema.safeParse(status).success).toBe(true);
    },
  );

  it('rejects an unknown status literal', () => {
    expect(importStatusSchema.safeParse('UNKNOWN').success).toBe(false);
  });

  it('rejects a lower-case status (case-sensitive)', () => {
    expect(importStatusSchema.safeParse('pending').success).toBe(false);
  });

  it('rejects a non-string value', () => {
    expect(importStatusSchema.safeParse(1).success).toBe(false);
  });
});

describe('importSummarySchema', () => {
  const VALID_SUMMARY: ImportSummary = {
    shows: 12,
    episodesWatched: 340,
    movies: 8,
    favorites: 5,
    ratings: 20,
    lists: 3,
    unresolved: 0,
  };

  it('accepts a well-formed summary with every counter present', () => {
    expect(importSummarySchema.safeParse(VALID_SUMMARY).success).toBe(true);
  });

  it('accepts a summary where every counter is zero (empty/no-op import)', () => {
    const emptySummary = {
      shows: 0,
      episodesWatched: 0,
      movies: 0,
      favorites: 0,
      ratings: 0,
      lists: 0,
      unresolved: 0,
    };
    expect(importSummarySchema.safeParse(emptySummary).success).toBe(true);
  });

  it.each(['shows', 'episodesWatched', 'movies', 'favorites', 'ratings', 'lists', 'unresolved'] as const)(
    'rejects a negative "%s" counter',
    (field) => {
      expect(importSummarySchema.safeParse({ ...VALID_SUMMARY, [field]: -1 }).success).toBe(false);
    },
  );

  it('rejects a non-integer counter (e.g. episodesWatched: 1.5)', () => {
    expect(importSummarySchema.safeParse({ ...VALID_SUMMARY, episodesWatched: 1.5 }).success).toBe(
      false,
    );
  });

  it.each(['shows', 'episodesWatched', 'movies', 'favorites', 'ratings', 'lists', 'unresolved'] as const)(
    'rejects a summary missing the "%s" field',
    (field) => {
      const { [field]: _omit, ...incomplete } = VALID_SUMMARY;
      expect(importSummarySchema.safeParse(incomplete).success).toBe(false);
    },
  );

  it('rejects an unexpected extra field (.strict())', () => {
    expect(importSummarySchema.safeParse({ ...VALID_SUMMARY, episodesTotal: 999 }).success).toBe(
      false,
    );
  });
});

describe('importJobResponseSchema', () => {
  const VALID_JOB: ImportJobResponse = {
    id: VALID_UUID,
    status: 'COMPLETED',
    sourceFormat: 'v2-consolidated',
    fileName: 'tvtime-export.zip',
    totalRecords: 128,
    processedRecords: 128,
    unresolvedRecords: 0,
    startedAt: '2026-07-09T10:00:00.000Z',
    completedAt: '2026-07-09T10:00:05.000Z',
    createdAt: '2026-07-09T09:59:58.000Z',
  };

  it('accepts a well-formed, fully-populated completed job (summary omitted — optional)', () => {
    expect(importJobResponseSchema.safeParse(VALID_JOB).success).toBe(true);
  });

  it('accepts the same job WITH a valid summary attached', () => {
    const withSummary = {
      ...VALID_JOB,
      summary: {
        shows: 10,
        episodesWatched: 200,
        movies: 4,
        favorites: 2,
        ratings: 15,
        lists: 1,
        unresolved: 0,
      },
    };
    expect(importJobResponseSchema.safeParse(withSummary).success).toBe(true);
  });

  it('rejects a job whose attached summary is malformed (delegates to importSummarySchema)', () => {
    const withBadSummary = { ...VALID_JOB, summary: { shows: -1 } };
    expect(importJobResponseSchema.safeParse(withBadSummary).success).toBe(false);
  });

  it('accepts a freshly-created PENDING job — every nullable field genuinely null, no summary yet', () => {
    const freshJob = {
      id: VALID_UUID,
      status: 'PENDING',
      sourceFormat: null,
      fileName: null,
      totalRecords: null,
      processedRecords: 0,
      unresolvedRecords: 0,
      startedAt: null,
      completedAt: null,
      createdAt: '2026-07-09T09:59:58.000Z',
    };
    expect(importJobResponseSchema.safeParse(freshJob).success).toBe(true);
  });

  it.each(['sourceFormat', 'fileName', 'totalRecords', 'startedAt', 'completedAt'] as const)(
    'accepts null on the nullable field "%s" in isolation',
    (field) => {
      expect(importJobResponseSchema.safeParse({ ...VALID_JOB, [field]: null }).success).toBe(true);
    },
  );

  it('rejects a null id (id is never nullable)', () => {
    expect(importJobResponseSchema.safeParse({ ...VALID_JOB, id: null }).success).toBe(false);
  });

  it('rejects a non-uuid id', () => {
    expect(importJobResponseSchema.safeParse({ ...VALID_JOB, id: 'not-a-uuid' }).success).toBe(false);
  });

  it('rejects an invalid status literal', () => {
    expect(importJobResponseSchema.safeParse({ ...VALID_JOB, status: 'DONE' }).success).toBe(false);
  });

  it('rejects a null status (status is never nullable, unlike sourceFormat/fileName)', () => {
    expect(importJobResponseSchema.safeParse({ ...VALID_JOB, status: null }).success).toBe(false);
  });

  it('rejects a null processedRecords (always a number, defaults to 0, never null)', () => {
    expect(importJobResponseSchema.safeParse({ ...VALID_JOB, processedRecords: null }).success).toBe(
      false,
    );
  });

  it('rejects a null unresolvedRecords (always a number, defaults to 0, never null)', () => {
    expect(importJobResponseSchema.safeParse({ ...VALID_JOB, unresolvedRecords: null }).success).toBe(
      false,
    );
  });

  it('rejects a non-integer processedRecords', () => {
    expect(importJobResponseSchema.safeParse({ ...VALID_JOB, processedRecords: 1.5 }).success).toBe(
      false,
    );
  });

  it('rejects a null createdAt (createdAt is never nullable)', () => {
    expect(importJobResponseSchema.safeParse({ ...VALID_JOB, createdAt: null }).success).toBe(false);
  });

  it('rejects a bare date (not a full ISO-8601 datetime) for createdAt', () => {
    expect(importJobResponseSchema.safeParse({ ...VALID_JOB, createdAt: '2026-07-09' }).success).toBe(
      false,
    );
  });

  it('rejects a bare date (not a full ISO-8601 datetime) for startedAt when non-null', () => {
    expect(
      importJobResponseSchema.safeParse({ ...VALID_JOB, startedAt: '2026-07-09' }).success,
    ).toBe(false);
  });

  it('rejects a job missing the "id" key entirely', () => {
    const { id: _omit, ...withoutId } = VALID_JOB;
    expect(importJobResponseSchema.safeParse(withoutId).success).toBe(false);
  });

  it('rejects an unexpected extra top-level field (.strict()), e.g. a leaked userId', () => {
    expect(importJobResponseSchema.safeParse({ ...VALID_JOB, userId: 'leak' }).success).toBe(false);
  });
});

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — T-g.0 (schéma liste shared)
 * ============================================================================
 * These tests require a NEW export that does not exist yet:
 *
 *   export const importJobListResponseSchema = z.array(importJobResponseSchema);
 *   export type ImportJobListResponse = z.infer<typeof importJobListResponseSchema>;
 *
 * to be added to `packages/shared/src/contracts/import.contract.ts` AND
 * surfaced from the barrel. Concretely, extend the existing explicit re-export
 * block in `packages/shared/src/contracts/index.ts` (the one that already lists
 * `importJobResponseSchema`, `importJobIdParamSchema`, …) with the two new
 * names:
 *
 *   export {
 *     importSummarySchema,
 *     importJobResponseSchema,
 *     importJobListResponseSchema,   // <-- add
 *     importJobIdParamSchema,
 *     type ImportSummary,
 *     type ImportJobResponse,
 *     type ImportJobListResponse,    // <-- add
 *     type ImportJobIdParam,
 *   } from './import.contract.js';
 *
 * so `@arcatv/shared` re-exports it like every other contract symbol. The
 * list schema is a PLAIN `z.array(...)` (no `{ items: [...] }` envelope) — the
 * import list endpoint returns a bare JSON array. Because each element is the
 * already-`.strict()` `importJobResponseSchema`, per-item extra-field
 * rejection comes for free (asserted below).
 * ============================================================================
 */
describe('importJobListResponseSchema', () => {
  const VALID_JOB: ImportJobResponse = {
    id: VALID_UUID,
    status: 'COMPLETED',
    sourceFormat: 'v2-consolidated',
    fileName: 'tvtime-export.zip',
    totalRecords: 128,
    processedRecords: 128,
    unresolvedRecords: 0,
    startedAt: '2026-07-09T10:00:00.000Z',
    completedAt: '2026-07-09T10:00:05.000Z',
    createdAt: '2026-07-09T09:59:58.000Z',
  };

  const SECOND_JOB: ImportJobResponse = {
    id: '018f5e3a-9c3e-7c3a-9c3e-000000000002',
    status: 'PENDING',
    sourceFormat: null,
    fileName: null,
    totalRecords: null,
    processedRecords: 0,
    unresolvedRecords: 0,
    startedAt: null,
    completedAt: null,
    createdAt: '2026-07-09T11:00:00.000Z',
  };

  it('accepts an empty array (user has never imported anything)', () => {
    expect(importJobListResponseSchema.safeParse([]).success).toBe(true);
  });

  it('accepts a single-element array of one valid job', () => {
    expect(importJobListResponseSchema.safeParse([VALID_JOB]).success).toBe(true);
  });

  it('accepts an N-element array of valid jobs', () => {
    const many = [VALID_JOB, SECOND_JOB, { ...VALID_JOB, id: '018f5e3a-9c3e-7c3a-9c3e-000000000003' }];
    expect(importJobListResponseSchema.safeParse(many).success).toBe(true);
  });

  it('parses to a value that is a real array with the same length', () => {
    const parsed = importJobListResponseSchema.parse([VALID_JOB, SECOND_JOB]);
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed).toHaveLength(2);
  });

  it('rejects a non-array value (e.g. an object envelope)', () => {
    expect(importJobListResponseSchema.safeParse({ items: [VALID_JOB] }).success).toBe(false);
  });

  it('rejects when ANY element carries an unexpected extra field (per-item .strict())', () => {
    expect(
      importJobListResponseSchema.safeParse([VALID_JOB, { ...SECOND_JOB, userId: 'leak' }]).success,
    ).toBe(false);
  });

  it('rejects when ANY element has a non-uuid id', () => {
    expect(
      importJobListResponseSchema.safeParse([VALID_JOB, { ...SECOND_JOB, id: 'not-a-uuid' }]).success,
    ).toBe(false);
  });

  it('rejects when ANY element has an invalid status literal', () => {
    expect(
      importJobListResponseSchema.safeParse([{ ...VALID_JOB, status: 'DONE' }, SECOND_JOB]).success,
    ).toBe(false);
  });

  it('rejects when ANY element is missing a required field', () => {
    const { id: _omit, ...withoutId } = SECOND_JOB;
    expect(importJobListResponseSchema.safeParse([VALID_JOB, withoutId]).success).toBe(false);
  });

  it('exposes ImportJobListResponse as the array element type (compile-time guard)', () => {
    const list: ImportJobListResponse = [VALID_JOB, SECOND_JOB];
    expect(list).toHaveLength(2);
  });
});

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — Feature B (VOIR + RETENTER unresolved)
 * ============================================================================
 * FOUR new exports must be added to
 * `packages/shared/src/contracts/import.contract.ts` AND surfaced from the
 * package barrel by extending the SAME explicit re-export block in
 * `packages/shared/src/contracts/index.ts` that already lists
 * `importJobResponseSchema`/`importJobListResponseSchema`/… — add:
 *
 *   importRecordStatusSchema,        type ImportRecordStatus
 *   importRecordSchema,              type ImportRecord
 *   importRecordListResponseSchema,  type ImportRecordListResponse
 *   importRecordsQuerySchema,        type ImportRecordsQuery
 *
 * Expected contract (mirrors every sibling: `.strict()` everywhere, query
 * numeric fields `z.coerce`-d because HTTP query params always arrive as
 * strings — same convention as `libraryQuerySchema`/`searchCatalogQuerySchema`):
 *
 *   // Full ImportRecord lifecycle status (mirrors the API-side
 *   // `ImportRecordStatus` union in
 *   // apps/api/src/import/application/ports/import-record-repository.port.ts):
 *   export const importRecordStatusSchema = z.enum([
 *     'PENDING', 'RESOLVED', 'UNRESOLVED', 'IGNORED',
 *   ]);
 *   export type ImportRecordStatus = z.infer<typeof importRecordStatusSchema>;
 *
 *   // One record row on the wire — the manual-resolution UI view. NOTE the
 *   // shape is deliberately NOT `ImportRecordRow` (the internal repo type):
 *   // `rawPayload`/`createdAt` are dropped, `fileTag` is projected out of
 *   // `rawPayload.fileTag`, and `resolutionNote` is surfaced.
 *   export const importRecordSchema = z.object({
 *     id: z.string().uuid(),
 *     rowNumber: z.number().int().nullable(),
 *     resolutionNote: z.string().nullable(),
 *     fileTag: z.string(),
 *   }).strict();
 *   export type ImportRecord = z.infer<typeof importRecordSchema>;
 *
 *   // Keyset-paginated envelope: `nextCursor` is the id of the last item
 *   // when a full page was returned, else null (opaque cursor — a bare
 *   // `z.string()`, NOT `.uuid()`, so the schema never over-constrains the
 *   // cursor contract even though today's cursor happens to be a record id).
 *   export const importRecordListResponseSchema = z.object({
 *     items: z.array(importRecordSchema),
 *     nextCursor: z.string().nullable(),
 *   }).strict();
 *   export type ImportRecordListResponse = z.infer<typeof importRecordListResponseSchema>;
 *
 *   // Query for GET /import/:id/records. `status` is RESTRICTED to the two
 *   // user-actionable states (UNRESOLVED default, IGNORED) — a UI never
 *   // paginates PENDING/RESOLVED here, so those are rejected outright rather
 *   // than silently accepted. `take` is bounded (default 50, max 200) to
 *   // cap a single-query read, same rationale as libraryQuerySchema.pageSize.
 *   export const importRecordsQuerySchema = z.object({
 *     status: z.enum(['UNRESOLVED', 'IGNORED']).default('UNRESOLVED'),
 *     afterId: z.string().uuid().optional(),
 *     take: z.coerce.number().int().positive().max(200).default(50),
 *   }).strict();
 *   export type ImportRecordsQuery = z.infer<typeof importRecordsQuerySchema>;
 * ============================================================================
 */

describe('importRecordStatusSchema', () => {
  it.each(['PENDING', 'RESOLVED', 'UNRESOLVED', 'IGNORED'])('accepts "%s"', (status) => {
    expect(importRecordStatusSchema.safeParse(status).success).toBe(true);
  });

  it('rejects an unknown status literal', () => {
    expect(importRecordStatusSchema.safeParse('SKIPPED').success).toBe(false);
  });

  it('rejects a lower-case status (case-sensitive)', () => {
    expect(importRecordStatusSchema.safeParse('unresolved').success).toBe(false);
  });

  it('rejects a non-string value', () => {
    expect(importRecordStatusSchema.safeParse(1).success).toBe(false);
  });
});

describe('importRecordSchema', () => {
  const VALID_RECORD: ImportRecord = {
    id: VALID_UUID,
    rowNumber: 7,
    resolutionNote: 'No TMDB match for tvdbId 9999',
    fileTag: 'tracking-prod-records-v2.csv',
    title: 'Fargo',
    mediaType: 'show',
  };

  it('accepts a well-formed record', () => {
    expect(importRecordSchema.safeParse(VALID_RECORD).success).toBe(true);
  });

  it('accepts a null title and a null mediaType (no recognizable title column)', () => {
    expect(importRecordSchema.safeParse({ ...VALID_RECORD, title: null, mediaType: null }).success).toBe(true);
  });

  it('rejects a record missing the title key (nullable ≠ optional)', () => {
    const { title: _omit, ...withoutTitle } = VALID_RECORD;
    expect(importRecordSchema.safeParse(withoutTitle).success).toBe(false);
  });

  it('rejects an unknown mediaType literal', () => {
    expect(importRecordSchema.safeParse({ ...VALID_RECORD, mediaType: 'season' }).success).toBe(false);
  });

  it('accepts a null rowNumber (a record may have no source line number)', () => {
    expect(importRecordSchema.safeParse({ ...VALID_RECORD, rowNumber: null }).success).toBe(true);
  });

  it('accepts a null resolutionNote (no note attached yet)', () => {
    expect(importRecordSchema.safeParse({ ...VALID_RECORD, resolutionNote: null }).success).toBe(true);
  });

  it('rejects a non-uuid id', () => {
    expect(importRecordSchema.safeParse({ ...VALID_RECORD, id: 'not-a-uuid' }).success).toBe(false);
  });

  it('rejects a non-integer rowNumber', () => {
    expect(importRecordSchema.safeParse({ ...VALID_RECORD, rowNumber: 1.5 }).success).toBe(false);
  });

  it('rejects a null fileTag (fileTag is a required, non-nullable string)', () => {
    expect(importRecordSchema.safeParse({ ...VALID_RECORD, fileTag: null }).success).toBe(false);
  });

  it('rejects a record missing the fileTag field entirely', () => {
    const { fileTag: _omit, ...withoutFileTag } = VALID_RECORD;
    expect(importRecordSchema.safeParse(withoutFileTag).success).toBe(false);
  });

  it('rejects a record missing the resolutionNote key (nullable ≠ optional — the key must be present)', () => {
    const { resolutionNote: _omit, ...withoutNote } = VALID_RECORD;
    expect(importRecordSchema.safeParse(withoutNote).success).toBe(false);
  });

  it('rejects an unexpected extra field (.strict()), e.g. a leaked rawPayload', () => {
    expect(
      importRecordSchema.safeParse({ ...VALID_RECORD, rawPayload: { fileTag: 'x' } }).success,
    ).toBe(false);
  });
});

describe('importRecordListResponseSchema', () => {
  const VALID_RECORD: ImportRecord = {
    id: VALID_UUID,
    rowNumber: 7,
    resolutionNote: null,
    fileTag: 'tracking-prod-records-v2.csv',
    title: 'Fargo',
    mediaType: 'show',
  };
  const SECOND_RECORD: ImportRecord = {
    id: '018f5e3a-9c3e-7c3a-9c3e-0000000000f2',
    rowNumber: 8,
    resolutionNote: 'ambiguous title',
    fileTag: 'tracking-prod-records-v2.csv',
    title: 'Ant-Man',
    mediaType: 'movie',
  };

  it('accepts an empty page with a null cursor (no unresolved records)', () => {
    expect(importRecordListResponseSchema.safeParse({ items: [], nextCursor: null }).success).toBe(true);
  });

  it('accepts a full page carrying a non-null cursor', () => {
    expect(
      importRecordListResponseSchema.safeParse({
        items: [VALID_RECORD, SECOND_RECORD],
        nextCursor: SECOND_RECORD.id,
      }).success,
    ).toBe(true);
  });

  it('parses to an object exposing the same items length and cursor', () => {
    const parsed: ImportRecordListResponse = importRecordListResponseSchema.parse({
      items: [VALID_RECORD],
      nextCursor: null,
    });
    expect(parsed.items).toHaveLength(1);
    expect(parsed.nextCursor).toBeNull();
  });

  it('rejects a payload missing the nextCursor key (must be present, may be null)', () => {
    expect(importRecordListResponseSchema.safeParse({ items: [] }).success).toBe(false);
  });

  it('rejects a non-array items', () => {
    expect(importRecordListResponseSchema.safeParse({ items: VALID_RECORD, nextCursor: null }).success).toBe(
      false,
    );
  });

  it('rejects when ANY item carries an unexpected extra field (per-item .strict())', () => {
    expect(
      importRecordListResponseSchema.safeParse({
        items: [{ ...VALID_RECORD, leaked: true }],
        nextCursor: null,
      }).success,
    ).toBe(false);
  });

  it('rejects an unexpected extra top-level field (.strict())', () => {
    expect(
      importRecordListResponseSchema.safeParse({ items: [], nextCursor: null, total: 0 }).success,
    ).toBe(false);
  });
});

describe('importRecordsQuerySchema', () => {
  it('defaults status to UNRESOLVED and take to 50 when nothing is supplied', () => {
    const parsed: ImportRecordsQuery = importRecordsQuerySchema.parse({});
    expect(parsed.status).toBe('UNRESOLVED');
    expect(parsed.take).toBe(50);
    expect(parsed.afterId).toBeUndefined();
  });

  it('accepts status IGNORED', () => {
    expect(importRecordsQuerySchema.safeParse({ status: 'IGNORED' }).success).toBe(true);
  });

  it.each(['PENDING', 'RESOLVED'])('rejects the non-actionable status "%s" (query is UNRESOLVED|IGNORED only)', (status) => {
    expect(importRecordsQuerySchema.safeParse({ status }).success).toBe(false);
  });

  it('coerces a numeric-string take ("25") to the number 25', () => {
    const parsed = importRecordsQuerySchema.parse({ take: '25' });
    expect(parsed.take).toBe(25);
  });

  it('accepts take at the 200 upper bound', () => {
    expect(importRecordsQuerySchema.safeParse({ take: '200' }).success).toBe(true);
  });

  it('rejects a take above the 200 upper bound', () => {
    expect(importRecordsQuerySchema.safeParse({ take: '201' }).success).toBe(false);
  });

  it.each(['0', '-1'])('rejects a non-positive take "%s"', (take) => {
    expect(importRecordsQuerySchema.safeParse({ take }).success).toBe(false);
  });

  it('rejects a non-integer take (1.5)', () => {
    expect(importRecordsQuerySchema.safeParse({ take: '1.5' }).success).toBe(false);
  });

  it('accepts a valid uuid afterId cursor', () => {
    expect(importRecordsQuerySchema.safeParse({ afterId: VALID_UUID }).success).toBe(true);
  });

  it('rejects a non-uuid afterId cursor', () => {
    expect(importRecordsQuerySchema.safeParse({ afterId: 'not-a-uuid' }).success).toBe(false);
  });

  it('rejects an unexpected extra field (.strict())', () => {
    expect(importRecordsQuerySchema.safeParse({ page: 2 }).success).toBe(false);
  });
});
