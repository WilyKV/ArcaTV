import { describe, expect, it } from 'vitest';

import {
  importJobResponseSchema,
  importStatusSchema,
  importSummarySchema,
  type ImportJobResponse,
  type ImportStatus,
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
    status: 'COMPLETED' as ImportStatus,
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
      status: 'PENDING' as ImportStatus,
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
