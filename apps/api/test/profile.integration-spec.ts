import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';
import { describe, expect, it, beforeAll, afterAll } from '@jest/globals';

import { PrismaProfileRepository } from '../src/profile/infrastructure/prisma-profile.repository.js';

/**
 * Integration tests for the `profile` module against a REAL Postgres
 * (testcontainers) — mirrors tracking.integration-spec.ts. Running
 * `prisma migrate deploy` in beforeAll also validates the hand-written
 * `add_user_profile_banner` / `add_follows` migrations end-to-end (the
 * banner CHECK constraint, the follows unique index, and the self-follow
 * CHECK), since those never run through the mocked-port unit tests.
 */

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('PrismaProfileRepository (integration)', () => {
  let container: StartedPostgreSqlContainer;
  let prisma: PrismaClient;
  let repository: PrismaProfileRepository;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:16-alpine')
      .withDatabase('arcatv_test')
      .withUsername('arcatv')
      .withPassword('arcatv')
      .start();

    const databaseUrl = container.getConnectionUri();

    execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
      cwd: apiRootDir,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: 'inherit',
    });

    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    await prisma.$connect();
    repository = new PrismaProfileRepository(prisma);
  }, 120_000);

  afterAll(async () => {
    await prisma.$disconnect();
    await container.stop();
  });

  async function createUser(email: string) {
    return prisma.user.create({ data: { email, passwordHash: 'test-hash', displayName: 'Test User' } });
  }

  describe('readProfile', () => {
    it('returns the display name, null banner and all-zero counts for a fresh account', async () => {
      const user = await createUser('profile-fresh@arcatv.test');

      const profile = await repository.readProfile(user.id);

      expect(profile).toEqual({
        displayName: 'Test User',
        bannerTmdbId: null,
        bannerMediaType: null,
        followingCount: 0,
        followersCount: 0,
        commentCount: 0,
      });
    });

    it('returns null for an unknown user id', async () => {
      await expect(
        repository.readProfile('00000000-0000-4000-8000-000000000000'),
      ).resolves.toBeNull();
    });

    it('counts following, followers and only non-empty rating comments for the caller', async () => {
      const me = await createUser('profile-counts-me@arcatv.test');
      const a = await createUser('profile-counts-a@arcatv.test');
      const b = await createUser('profile-counts-b@arcatv.test');

      // me follows a and b (following = 2); a follows me (followers = 1).
      await repository.follow(me.id, a.id);
      await repository.follow(me.id, b.id);
      await repository.follow(a.id, me.id);

      // ratings: one with a comment (counts), one empty (excluded), one null (excluded).
      const show1 = await prisma.show.create({ data: { tmdbId: 7001, title: 'Rated Show 1' } });
      const show2 = await prisma.show.create({ data: { tmdbId: 7002, title: 'Rated Show 2' } });
      const show3 = await prisma.show.create({ data: { tmdbId: 7003, title: 'Rated Show 3' } });
      await prisma.rating.create({ data: { userId: me.id, showId: show1.id, score: 8, comment: 'Great!' } });
      await prisma.rating.create({ data: { userId: me.id, showId: show2.id, score: 5, comment: '' } });
      await prisma.rating.create({ data: { userId: me.id, showId: show3.id, score: 9, comment: null } });

      const profile = await repository.readProfile(me.id);

      expect(profile).toMatchObject({ followingCount: 2, followersCount: 1, commentCount: 1 });
    });
  });

  describe('updateProfile', () => {
    it('sets and then clears the banner columns', async () => {
      const user = await createUser('profile-banner@arcatv.test');

      await repository.updateProfile(user.id, { bannerTmdbId: 1399, bannerMediaType: 'show' });
      await expect(repository.readProfile(user.id)).resolves.toMatchObject({
        bannerTmdbId: 1399,
        bannerMediaType: 'show',
      });

      await repository.updateProfile(user.id, { bannerTmdbId: null, bannerMediaType: null });
      await expect(repository.readProfile(user.id)).resolves.toMatchObject({
        bannerTmdbId: null,
        bannerMediaType: null,
      });
    });

    it('updates only the fields present in the patch', async () => {
      const user = await createUser('profile-partial@arcatv.test');
      await repository.updateProfile(user.id, { bannerTmdbId: 42, bannerMediaType: 'movie' });

      await repository.updateProfile(user.id, { displayName: 'Renamed' });

      await expect(repository.readProfile(user.id)).resolves.toMatchObject({
        displayName: 'Renamed',
        bannerTmdbId: 42,
        bannerMediaType: 'movie',
      });
    });
  });

  describe('follow / unfollow', () => {
    it('is idempotent when following the same user twice', async () => {
      const me = await createUser('follow-idem-me@arcatv.test');
      const other = await createUser('follow-idem-other@arcatv.test');

      await repository.follow(me.id, other.id);
      await expect(repository.follow(me.id, other.id)).resolves.toBeUndefined();

      await expect(prisma.follow.count({ where: { followerId: me.id, followingId: other.id } })).resolves.toBe(1);
    });

    it('removes the edge on unfollow and is a no-op when not following', async () => {
      const me = await createUser('unfollow-me@arcatv.test');
      const other = await createUser('unfollow-other@arcatv.test');
      await repository.follow(me.id, other.id);

      await repository.unfollow(me.id, other.id);
      await expect(prisma.follow.count({ where: { followerId: me.id, followingId: other.id } })).resolves.toBe(0);

      // second unfollow: no throw.
      await expect(repository.unfollow(me.id, other.id)).resolves.toBeUndefined();
    });

    it('rejects a self-follow at the database level (CHECK constraint)', async () => {
      const user = await createUser('self-follow@arcatv.test');

      await expect(
        prisma.follow.create({ data: { followerId: user.id, followingId: user.id } }),
      ).rejects.toThrow();
    });
  });

  describe('userExists', () => {
    it('is true for an existing user and false otherwise', async () => {
      const user = await createUser('exists@arcatv.test');

      await expect(repository.userExists(user.id)).resolves.toBe(true);
      await expect(repository.userExists('00000000-0000-4000-8000-000000000000')).resolves.toBe(false);
    });
  });
});
