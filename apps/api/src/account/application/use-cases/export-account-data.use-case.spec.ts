import type { AccountExport } from '@bingelog/shared';
import { describe, expect, it, jest } from '@jest/globals';

import {
  ExportAccountDataUseCase,
  type AccountDataExporterPort,
} from './export-account-data.use-case.js';

/**
 * Pure use-case unit test: the exporter port is a hand-rolled mock, no
 * Prisma/network/filesystem involved (InitialPrompt.md §7 clean-architecture
 * layering) — mirrors get-me.use-case.spec.ts / delete-account.use-case.spec.ts.
 * Documents the expected contract for the (not-yet-written) production code
 * (Module D / RGPD — right to data portability, GET /api/v1/auth/me/export):
 *
 *   interface AccountDataExporterPort {
 *     exportForUser(userId: string): Promise<AccountExport>;
 *   }
 *
 *   interface ExportAccountDataUseCaseDeps {
 *     exporter: AccountDataExporterPort;
 *   }
 *
 *   class ExportAccountDataUseCase {
 *     constructor(deps: ExportAccountDataUseCaseDeps);
 *     execute(userId: string): Promise<AccountExport>;
 *   }
 *
 * The use-case is a thin orchestrator: it delegates the whole cross-table
 * join/reconstruction (tracked items, watched episodes, ratings, favorites,
 * lists — each identified by its TMDB identity via the catalog relations) to
 * the injected `AccountDataExporterPort`, and re-validates the result via
 * `accountExportSchema.parse(...)` as a defensive regression guard before
 * returning it — exactly like `AccountController.me`'s
 * `meResponseSchema.parse(user)` call. The actual Prisma join logic belongs
 * to the port's real (Prisma-backed) implementation and is exercised
 * end-to-end by apps/api/test/account-export.e2e-spec.ts, not here.
 */

// `accountExportSchema` requires `account.id` to be a UUID (z.string().uuid()),
// matching `User.id @db.Uuid` — these are real, well-formed UUID v4 literals
// (not the placeholder strings 'user-1'/'user-42' that used to live here),
// so that `ExportAccountDataUseCase.execute()`'s defensive
// `accountExportSchema.parse(...)` actually accepts these fixtures.
const ACCOUNT_ID_1 = '11111111-1111-4111-8111-111111111111';
const ACCOUNT_ID_2 = '22222222-2222-4222-8222-222222222222';

function buildExport(overrides: Partial<AccountExport> = {}): AccountExport {
  return {
    exportedAt: '2026-07-08T12:00:00.000Z',
    account: {
      id: ACCOUNT_ID_1,
      email: 'jane@bingelog.test',
      displayName: 'Jane Doe',
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    trackedItems: [],
    watchedEpisodes: [],
    ratings: [],
    favorites: [],
    lists: [],
    ...overrides,
  };
}

function createDeps(exportData: AccountExport) {
  const exporter = {
    exportForUser: jest.fn<AccountDataExporterPort['exportForUser']>((_userId: string) =>
      Promise.resolve(exportData),
    ),
  };

  return { exporter };
}

function createUseCase(deps: ReturnType<typeof createDeps>): ExportAccountDataUseCase {
  return new ExportAccountDataUseCase(deps);
}

describe('ExportAccountDataUseCase', () => {
  it('returns the AccountExport the exporter port resolves for the given userId', async () => {
    const deps = createDeps(buildExport());
    const useCase = createUseCase(deps);

    const result = await useCase.execute(ACCOUNT_ID_1);

    expect(result).toEqual(buildExport());
  });

  it('passes the exact userId through to the exporter port, unchanged', async () => {
    const deps = createDeps(buildExport({ account: { ...buildExport().account, id: ACCOUNT_ID_2 } }));
    const useCase = createUseCase(deps);

    await useCase.execute(ACCOUNT_ID_2);

    expect(deps.exporter.exportForUser).toHaveBeenCalledTimes(1);
    expect(deps.exporter.exportForUser).toHaveBeenCalledWith(ACCOUNT_ID_2);
  });

  it('never calls the exporter port more than once per execute()', async () => {
    const deps = createDeps(buildExport());
    const useCase = createUseCase(deps);

    await useCase.execute(ACCOUNT_ID_1);

    expect(deps.exporter.exportForUser).toHaveBeenCalledTimes(1);
  });

  it('returns populated collections from the port unchanged (pure pass-through orchestration)', async () => {
    const populated = buildExport({
      trackedItems: [
        {
          mediaType: 'show',
          tmdbId: 1399,
          status: 'WATCHING',
          createdAt: '2026-01-02T00:00:00.000Z',
          updatedAt: '2026-01-03T00:00:00.000Z',
        },
      ],
      favorites: [{ mediaType: 'movie', tmdbId: 438631, createdAt: '2026-01-06T00:00:00.000Z' }],
      ratings: [
        {
          target: { targetType: 'show', tmdbId: 1399 },
          score: 8,
          comment: null,
          createdAt: '2026-01-05T00:00:00.000Z',
        },
      ],
      lists: [
        {
          name: 'Weekend Binges',
          description: null,
          createdAt: '2026-01-07T00:00:00.000Z',
          items: [{ mediaType: 'show', tmdbId: 1399, position: 0 }],
        },
      ],
    });
    const deps = createDeps(populated);
    const useCase = createUseCase(deps);

    const result = await useCase.execute(ACCOUNT_ID_1);

    expect(result.trackedItems).toEqual(populated.trackedItems);
    expect(result.favorites).toEqual(populated.favorites);
    expect(result.ratings).toEqual(populated.ratings);
    expect(result.lists).toEqual(populated.lists);
  });

  it('rejects when the exporter port returns a malformed export (defensive accountExportSchema.parse validation)', async () => {
    const malformed = {
      ...buildExport(),
      account: { ...buildExport().account, email: 'not-an-email' },
    };
    const deps = createDeps(malformed);
    const useCase = createUseCase(deps);

    await expect(useCase.execute(ACCOUNT_ID_1)).rejects.toThrow();
  });

  it('rejects when the exporter port returns an export with a rating score outside the 1-10 range (defensive validation)', async () => {
    const malformed = {
      ...buildExport(),
      ratings: [
        { target: { targetType: 'movie', tmdbId: 1 }, score: 42, comment: null, createdAt: '2026-01-05T00:00:00.000Z' },
      ],
    } as unknown as AccountExport;
    const deps = createDeps(malformed);
    const useCase = createUseCase(deps);

    await expect(useCase.execute(ACCOUNT_ID_1)).rejects.toThrow();
  });

  it('propagates a rejection from the exporter port instead of swallowing it', async () => {
    const deps = createDeps(buildExport());
    deps.exporter.exportForUser.mockRejectedValue(new Error('db unreachable'));
    const useCase = createUseCase(deps);

    await expect(useCase.execute(ACCOUNT_ID_1)).rejects.toThrow('db unreachable');
  });
});
