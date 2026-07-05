import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient, TrackStatus } from '@prisma/client';

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Verifies, against a real Postgres, the key integrity constraints called
 * out in InitialPrompt.md §8: UNIQUE(tmdb_id) on catalog entities,
 * UNIQUE(user_id, episode_id) on EpisodeWatch, and the exclusivity CHECK on
 * TrackedItem's polymorphic show_id/movie_id columns. Spins up its own
 * disposable Postgres container (no shared fixture), so it only needs Docker
 * — no docker-compose stack required — but is slow enough to be run
 * separately from unit tests (`pnpm test:integration`).
 */
describe('Prisma schema constraints (integration)', () => {
  let container: StartedPostgreSqlContainer;
  let prisma: PrismaClient;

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
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await container.stop();
  });

  async function createUser(email: string) {
    return prisma.user.create({
      data: { email, passwordHash: 'test-hash', displayName: 'Test User' },
    });
  }

  it('rejects a second Show with a duplicate tmdb_id', async () => {
    await prisma.show.create({ data: { tmdbId: 42, title: 'Original Show' } });

    await expect(
      prisma.show.create({ data: { tmdbId: 42, title: 'Duplicate Show' } }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('rejects a second EpisodeWatch for the same (user, episode) pair', async () => {
    const user = await createUser('watch-uniqueness@bingelog.test');
    const show = await prisma.show.create({ data: { tmdbId: 100, title: 'Watch Show' } });
    const season = await prisma.season.create({ data: { showId: show.id, seasonNumber: 1 } });
    const episode = await prisma.episode.create({
      data: { seasonId: season.id, episodeNumber: 1 },
    });

    await prisma.episodeWatch.create({ data: { userId: user.id, episodeId: episode.id } });

    await expect(
      prisma.episodeWatch.create({ data: { userId: user.id, episodeId: episode.id } }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('rejects a TrackedItem with neither show_id nor movie_id set', async () => {
    const user = await createUser('tracked-none@bingelog.test');

    await expect(
      prisma.trackedItem.create({
        data: { userId: user.id, status: TrackStatus.WATCHING },
      }),
    ).rejects.toThrow();
  });

  it('rejects a TrackedItem with both show_id and movie_id set', async () => {
    const user = await createUser('tracked-both@bingelog.test');
    const show = await prisma.show.create({ data: { tmdbId: 200, title: 'Exclusive Show' } });
    const movie = await prisma.movie.create({ data: { tmdbId: 201, title: 'Exclusive Movie' } });

    await expect(
      prisma.trackedItem.create({
        data: { userId: user.id, showId: show.id, movieId: movie.id, status: TrackStatus.PLANNED },
      }),
    ).rejects.toThrow();
  });

  it('accepts a TrackedItem with exactly one of show_id/movie_id set', async () => {
    const user = await createUser('tracked-valid@bingelog.test');
    const show = await prisma.show.create({ data: { tmdbId: 300, title: 'Valid Show' } });

    await expect(
      prisma.trackedItem.create({
        data: { userId: user.id, showId: show.id, status: TrackStatus.PLANNED },
      }),
    ).resolves.toMatchObject({ showId: show.id, movieId: null });
  });
});
