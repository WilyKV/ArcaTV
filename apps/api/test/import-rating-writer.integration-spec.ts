import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';

// T-e (RED): neither of these two modules exists yet — see the NOTE block
// below. Importing them here is intentional: until the Green-phase developer
// creates both files, this whole spec file fails to type-check, which is the
// expected Red state (same convention as
// `apps/api/test/import-favorite-writer.integration-spec.ts`).
import { IMPORT_RATING_WRITER } from '../src/import/application/ports/import-rating-writer.port.js';
import { PrismaImportRatingWriterRepository } from '../src/import/infrastructure/prisma-import-rating-writer.repository.js';
import type { PrismaService } from '../src/common/prisma/prisma.service.js';

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — tranche T-e (import writer: notes films)
 * ============================================================================
 * Real Postgres, real repository, no mocks — same disposable-container
 * pattern as `apps/api/test/import-favorite-writer.integration-spec.ts`: one
 * fresh container per file, `prisma migrate deploy` in `beforeAll`, every
 * test seeds its own distinct fixture data.
 *
 * ----------------------------------------------------------------------------
 * WHY THIS IS A SEPARATE PORT, NOT A REUSE OF `ratings`'s own repository
 * (same R2 module-boundary discipline already applied to
 * `ImportFavoriteWriterPort`/`ImportWatchWriterPort` not depending on
 * `tracking`/`ratings`'s concrete classes)
 * ----------------------------------------------------------------------------
 * `apps/api/src/ratings/infrastructure/prisma-ratings.repository.ts` already
 * has `PrismaRatingsRepository.upsertForMovie({ userId, movieId, score,
 * comment })` — returning an enriched `{ record: RatingRecord; created:
 * boolean }` shape built for `RatingsController`'s HTTP response
 * (`tmdbId`/target-type discrimination via `TARGET_INCLUDE`). The import
 * pipeline needs none of that: it only ever needs a fire-and-forget write.
 * The `import` module gets its own narrow write port
 * (`ImportRatingWriterPort`), consistent with `ImportFavoriteWriterPort` and
 * `ImportWatchWriterPort` already not depending on their sibling modules'
 * concrete repositories.
 *
 * Two files to create:
 *
 *   // apps/api/src/import/application/ports/import-rating-writer.port.ts
 *   export interface ImportRatingWriterPort {
 *     upsertMovieRating(userId: string, movieId: string, score: number): Promise<void>;
 *   }
 *   export const IMPORT_RATING_WRITER = Symbol('IMPORT_RATING_WRITER');
 *
 *   // apps/api/src/import/infrastructure/prisma-import-rating-writer.repository.ts
 *   import { Injectable } from '@nestjs/common';
 *   import type { PrismaService } from '../../common/prisma/prisma.service.js';
 *   import type { ImportRatingWriterPort } from '../application/ports/import-rating-writer.port.js';
 *
 *   @Injectable()
 *   export class PrismaImportRatingWriterRepository implements ImportRatingWriterPort {
 *     constructor(private readonly prisma: PrismaService) {}
 *
 *     async upsertMovieRating(userId: string, movieId: string, score: number): Promise<void> {
 *       await this.prisma.rating.upsert({
 *         where: { userId_movieId: { userId, movieId } },
 *         create: { userId, movieId, score },
 *         update: { score },
 *       });
 *     }
 *   }
 *
 * IDEMPOTENCE STRATEGY — real Prisma `upsert`, NOT "create + catch P2002"
 * (unlike `PrismaImportFavoriteWriterRepository`): `Rating.score` IS mutable,
 * current-state data (a re-imported/re-rated movie's score is
 * last-write-wins, exactly like `upsertTrackedShow`/`upsertTrackedMovie` in
 * `ImportWatchWriterPort` — see that repository's own integration spec NOTE
 * for the identical rationale). This mirrors
 * `PrismaRatingsRepository.upsertForMovie` verbatim on the write side, minus
 * the enriched read-back this narrower import-only port has no use for. No
 * `comment` field: TV Time's ratings export never carries free-text review
 * content in scope for M1, so `Rating.comment` is simply left unset (`null`)
 * by every import-driven upsert — untouched by an `update` that never
 * mentions it.
 *
 * UNIQUE constraint this behavior relies on (verified directly against
 * `apps/api/prisma/schema.prisma`, `Rating` model): `@@unique([userId,
 * movieId])` — Prisma compiles this compound-key name to `userId_movieId`
 * (same name already used by `PrismaRatingsRepository.upsertForMovie`/
 * `findByUserAndMovie`). ALREADY EXISTS on the model. NO MIGRATION NEEDED for
 * this tranche.
 *
 * Schema note (do not "fix" this, it is intentional): `Rating.showId`/
 * `seasonId`/`episodeId`/`movieId` are all nullable, with the model
 * documented (and DB-enforced via a hand-written CHECK constraint, not
 * expressible in Prisma's schema language) as "exactly one target". The
 * tests below therefore only ever set `movieId` (via `upsertMovieRating`),
 * producing a movie-only `Rating` — every test asserts `showId`/`seasonId`/
 * `episodeId` are all `null` on the resulting row, mirroring
 * `import-favorite-writer.integration-spec.ts`'s own "show XOR movie"
 * assertion style.
 * ============================================================================
 */
describe('import rating writer (integration)', () => {
  let container: StartedPostgreSqlContainer;
  let prisma: PrismaClient;
  let writer: PrismaImportRatingWriterRepository;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:16-alpine')
      .withDatabase('bingelog_test')
      .withUsername('bingelog')
      .withPassword('bingelog')
      .start();

    const databaseUrl = container.getConnectionUri();

    execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
      cwd: apiRootDir,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: 'inherit',
    });

    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    await prisma.$connect();

    // `PrismaService` is just `PrismaClient` plus Nest lifecycle hooks this
    // repository-only test never triggers — a plain `PrismaClient` connected
    // to the test container is structurally compatible (same cast used by
    // `import-favorite-writer.integration-spec.ts` and
    // `import-watch-writer.integration-spec.ts`).
    writer = new PrismaImportRatingWriterRepository(prisma as unknown as PrismaService);
  }, 120_000);

  afterAll(async () => {
    await prisma.$disconnect();
    await container.stop();
  });

  async function createUser(email: string) {
    return prisma.user.create({
      data: { email, passwordHash: 'test-hash', displayName: 'Test User' },
    });
  }

  /**
   * Fixture helper: creates a Movie directly via Prisma (bypassing the
   * writer under test and the `catalog` module entirely) so tests have a
   * real UUID satisfying `Rating.movieId`'s FK. `tmdbId` is deliberately
   * unique per call (via `tmdbIdSeed`) to avoid colliding with
   * `Movie.tmdbId`'s own `@unique` constraint across tests in this file
   * (same pattern as `import-watch-writer.integration-spec.ts`'s
   * `createMovie`).
   */
  async function createMovie(tmdbIdSeed: number) {
    return prisma.movie.create({
      data: { tmdbId: tmdbIdSeed, title: `Fixture Movie ${tmdbIdSeed}` },
    });
  }

  describe('upsertMovieRating — creates a Rating when none exists yet', () => {
    it('creates a new Rating(userId, movieId, score) with every other target null', async () => {
      const user = await createUser('rating-writer-create@bingelog.test');
      const movie = await createMovie(930001);

      await writer.upsertMovieRating(user.id, movie.id, 8);

      const row = await prisma.rating.findUniqueOrThrow({
        where: { userId_movieId: { userId: user.id, movieId: movie.id } },
      });
      expect(row.userId).toBe(user.id);
      expect(row.movieId).toBe(movie.id);
      expect(row.score).toBe(8);
      // Exactly-one-target CHECK constraint (schema.prisma doc comment): a
      // movie-only rating must leave every other target null.
      expect(row.showId).toBeNull();
      expect(row.seasonId).toBeNull();
      expect(row.episodeId).toBeNull();
    });

    it('leaves comment null — TV Time ratings import carries no free-text review content', async () => {
      const user = await createUser('rating-writer-no-comment@bingelog.test');
      const movie = await createMovie(930002);

      await writer.upsertMovieRating(user.id, movie.id, 5);

      const row = await prisma.rating.findUniqueOrThrow({
        where: { userId_movieId: { userId: user.id, movieId: movie.id } },
      });
      expect(row.comment).toBeNull();
    });
  });

  describe('upsertMovieRating — idempotence (score last-write-wins, no duplicate row)', () => {
    it('replaying the SAME (userId, movieId) with a DIFFERENT score updates the existing row instead of creating a second one', async () => {
      const user = await createUser('rating-writer-replay-update@bingelog.test');
      const movie = await createMovie(930003);

      await writer.upsertMovieRating(user.id, movie.id, 3);
      await writer.upsertMovieRating(user.id, movie.id, 9);

      const rows = await prisma.rating.findMany({ where: { userId: user.id, movieId: movie.id } });
      expect(rows).toHaveLength(1);
      expect(rows[0]?.score).toBe(9);
    });

    it('replaying the SAME (userId, movieId) a THIRD time still leaves exactly one row, with the LAST score written winning', async () => {
      const user = await createUser('rating-writer-replay-thrice@bingelog.test');
      const movie = await createMovie(930004);

      await writer.upsertMovieRating(user.id, movie.id, 2);
      await writer.upsertMovieRating(user.id, movie.id, 6);
      await expect(writer.upsertMovieRating(user.id, movie.id, 10)).resolves.toBeUndefined();

      const rows = await prisma.rating.findMany({ where: { userId: user.id, movieId: movie.id } });
      expect(rows).toHaveLength(1);
      expect(rows[0]?.score).toBe(10);
    });

    it('replaying with the SAME score is a true no-op — still exactly one row', async () => {
      const user = await createUser('rating-writer-replay-same-score@bingelog.test');
      const movie = await createMovie(930005);

      await writer.upsertMovieRating(user.id, movie.id, 7);
      await writer.upsertMovieRating(user.id, movie.id, 7);

      const rows = await prisma.rating.findMany({ where: { userId: user.id, movieId: movie.id } });
      expect(rows).toHaveLength(1);
      expect(rows[0]?.score).toBe(7);
    });
  });

  describe('upsertMovieRating — isolation (scoped by userId)', () => {
    it('is scoped by userId — two different users rating the SAME movie each get their own Rating row', async () => {
      const userA = await createUser('rating-writer-isolation-a@bingelog.test');
      const userB = await createUser('rating-writer-isolation-b@bingelog.test');
      const movie = await createMovie(930006);

      await writer.upsertMovieRating(userA.id, movie.id, 4);
      await writer.upsertMovieRating(userB.id, movie.id, 9);

      const rowA = await prisma.rating.findUniqueOrThrow({
        where: { userId_movieId: { userId: userA.id, movieId: movie.id } },
      });
      const rowB = await prisma.rating.findUniqueOrThrow({
        where: { userId_movieId: { userId: userB.id, movieId: movie.id } },
      });
      expect(rowA.score).toBe(4);
      expect(rowB.score).toBe(9);
    });

    it('rating a movie for user A never creates or affects any Rating row for user B', async () => {
      const userA = await createUser('rating-writer-isolation-no-leak-a@bingelog.test');
      const userB = await createUser('rating-writer-isolation-no-leak-b@bingelog.test');
      const movie = await createMovie(930007);

      await writer.upsertMovieRating(userA.id, movie.id, 6);

      await expect(prisma.rating.count({ where: { userId: userB.id, movieId: movie.id } })).resolves.toBe(0);
      await expect(prisma.rating.count({ where: { userId: userA.id, movieId: movie.id } })).resolves.toBe(1);
    });

    it('updating user A\'s rating never changes user B\'s independently-set rating for the same movie', async () => {
      const userA = await createUser('rating-writer-isolation-no-cross-update-a@bingelog.test');
      const userB = await createUser('rating-writer-isolation-no-cross-update-b@bingelog.test');
      const movie = await createMovie(930008);

      await writer.upsertMovieRating(userA.id, movie.id, 5);
      await writer.upsertMovieRating(userB.id, movie.id, 5);
      await writer.upsertMovieRating(userA.id, movie.id, 1);

      const rowB = await prisma.rating.findUniqueOrThrow({
        where: { userId_movieId: { userId: userB.id, movieId: movie.id } },
      });
      expect(rowB.score).toBe(5);
    });
  });

  describe('DI token', () => {
    it('IMPORT_RATING_WRITER is a defined symbol', () => {
      expect(typeof IMPORT_RATING_WRITER).toBe('symbol');
    });
  });
});
