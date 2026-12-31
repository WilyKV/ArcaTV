import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { CallToolResultSchema, TextContentSchema } from '@modelcontextprotocol/sdk/types.js';
import { VersioningType, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { ZodValidationPipe } from 'nestjs-zod';
import request from 'supertest';
import { accountExportSchema, assistantTokenListSchema, createdAssistantTokenSchema, listDetailResponseSchema, listListsResponseSchema, listResponseSchema, marathonShareCopySchema, marathonShareStatusSchema, MAX_SHARED_MARATHON_ITEMS, sharedMarathonSchema } from '@arcatv/shared';

import { AppModule } from '../src/app.module.js';
import { TmdbHttpClient } from '../src/catalog/infrastructure/tmdb-http-client.js';
import { ProblemDetailsFilter } from '../src/common/filters/problem-details.filter.js';
import { mountMarathonShareBodyParser } from '../src/lists/sharing/marathon-share-http.js';

const PASSWORD = 'Test-Only-Horse-43!';
const OWNER_EMAIL = 'assistant-owner@example.test';
const OTHER_EMAIL = 'assistant-other@example.test';

function auth(token: string): { Authorization: string } {
  return { Authorization: 'Bearer ' + token };
}

function toolText(result: unknown): string {
  return TextContentSchema.parse(CallToolResultSchema.parse(result).content[0]).text;
}

describe('Personal MCP access', () => {
  let container: StartedPostgreSqlContainer | undefined;
  let prisma: PrismaClient;
  let app: INestApplication;
  let ownerSession: string;
  let otherSession: string;
  let readToken: string;
  let writeToken: string;
  let readTokenId: string;
  let writeTokenId: string;
  let otherListId: string;

  function http(): ReturnType<typeof request> {
    return request(app.getHttpServer() as Parameters<typeof request>[0]);
  }

  async function login(email: string): Promise<string> {
    await http().post('/api/v1/auth/register').send({ email, displayName: 'Test utilisateur', password: PASSWORD }).expect(201);
    const response = await http().post('/api/v1/auth/login').send({ email, password: PASSWORD }).expect(200);
    return (response.body as { accessToken: string }).accessToken;
  }

  async function connect(token: string): Promise<Client> {
    const client = new Client({ name: 'ArcaTV e2e', version: '1.0.0' });
    const transport = new StreamableHTTPClientTransport(new URL('/api/v1/mcp', await app.getUrl()), {
      requestInit: { headers: auth(token) },
    });
    try {
      await client.connect(transport);
      return client;
    } catch (error) {
      await client.close();
      throw error;
    }
  }

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:16-alpine')
      .withDatabase('arcatv_test').withUsername('arcatv').withPassword('arcatv').start();
    const databaseUrl = container.getConnectionUri();
    process.env['DATABASE_URL'] = databaseUrl;
    process.env['JWT_ACCESS_SECRET'] = 'mcp-e2e-session-secret-for-tests-only';
    process.env['TMDB_API_KEY'] = 'mcp-e2e-provider-key';
    delete process.env['AUTH_ALLOWED_EMAILS'];
    execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
      cwd: fileURLToPath(new URL('../', import.meta.url)), env: { ...process.env, DATABASE_URL: databaseUrl }, stdio: 'inherit',
    });

    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(TmdbHttpClient)
      .useValue({
        searchByTitle: () => Promise.resolve({
          page: 1, totalPages: 1, totalResults: 1, results: [{
            tmdbId: 105, title: 'Retour vers le futur', originalTitle: 'Back to the Future',
            year: 1985, mediaType: 'MOVIE', posterPath: null,
          }],
        }),
        getMovieDetails: (tmdbId: number) => Promise.resolve({
          tmdbId, title: 'Back to the Future', originalTitle: null, imdbId: null,
          overview: null, posterPath: null, releaseDate: '1985-07-03', runtimeMinutes: 116,
        }),
      })
      .compile();

    app = moduleRef.createNestApplication();
    mountMarathonShareBodyParser(app);
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    app.useGlobalPipes(new ZodValidationPipe());
    app.useGlobalFilters(new ProblemDetailsFilter());
    await app.listen(0, '127.0.0.1');

    ownerSession = await login(OWNER_EMAIL);
    otherSession = await login(OTHER_EMAIL);
    await http().post('/api/v1/assistant/tokens').set(auth(ownerSession))
      .send({ label: 'Local only', access: 'read' }).expect(403);
    await prisma.user.updateMany({ where: { email: { in: [OWNER_EMAIL, OTHER_EMAIL] } }, data: { isAdmin: true } });

    for (const access of ['read', 'write'] as const) {
      const response = await http().post('/api/v1/assistant/tokens').set(auth(ownerSession))
        .send({ label: 'MCP ' + access, access }).expect(201);
      const data = createdAssistantTokenSchema.parse(response.body);
      if (access === 'read') {
        readToken = data.token;
        readTokenId = data.id;
      } else {
        writeToken = data.token;
        writeTokenId = data.id;
      }
    }

    const otherList = await http().post('/api/v1/lists').set(auth(otherSession)).send({ name: 'Other user’s list' }).expect(201);
    otherListId = listResponseSchema.parse(otherList.body).id;
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await prisma?.$disconnect();
    await container?.stop();
  });

  it('accepts only the dedicated token and checks the origin', async () => {
    const unauthorized = await http().post('/api/v1/mcp').send({}).expect(401);
    expect(unauthorized.headers['www-authenticate']).toMatch(/^Bearer/);
    await http().post('/api/v1/mcp').set(auth(ownerSession)).send({}).expect(401);
    await http().post('/api/v1/mcp').set(auth(readToken)).set('Origin', 'https://other.invalid').send({}).expect(403);
    await http().get('/api/v1/auth/me').set(auth(writeToken)).expect(401);
    await http().get('/api/v1/assistant/tokens').set(auth(writeToken)).expect(401);
    await http().get('/api/v1/mcp').set(auth(readToken)).expect(405);
  });

  it('lists token metadata for the owner and exports no token or digest', async () => {
    const response = await http().get('/api/v1/assistant/tokens').set(auth(ownerSession)).expect(200);
    expect(assistantTokenListSchema.parse(response.body).tokens).toHaveLength(2);
    const other = await http().get('/api/v1/assistant/tokens').set(auth(otherSession)).expect(200);
    expect(assistantTokenListSchema.parse(other.body).tokens).toHaveLength(0);
    const exported = await http().get('/api/v1/auth/me/export').set(auth(ownerSession)).expect(200);
    expect(exported.body).toHaveProperty('assistantTokens', [
      expect.objectContaining({ label: 'MCP read', access: 'read' }),
      expect.objectContaining({ label: 'MCP write', access: 'write' }),
    ]);
    expect(JSON.stringify(exported.body)).not.toContain(readToken);
    expect(JSON.stringify(exported.body)).not.toContain(writeToken);
    expect(JSON.stringify(exported.body)).not.toContain('digest');
  });

  it('discovers and invokes only read tools with a read-only token', async () => {
    const client = await connect(readToken);
    try {
      const { tools } = await client.listTools();
      expect(tools.map((tool) => tool.name).sort()).toEqual(['get_marathon', 'list_library', 'list_marathons', 'list_show_seasons', 'search_titles']);
      const response = await client.callTool({ name: 'search_titles', arguments: { query: 'Retour vers le futur 1985', type: 'movie' } });
      expect(response.isError).not.toBe(true);
      expect(JSON.stringify(response.content)).toContain('Retour vers le futur');
      const forbidden = await client.callTool({ name: 'create_marathon', arguments: { name: 'Unwanted' } });
      expect(forbidden.isError).toBe(true);
    } finally {
      await client.close();
    }
  });

  it('writes to its own marathon and cannot read or change another account’s marathon', async () => {
    const client = await connect(writeToken);
    try {
      const tracked = await client.callTool({ name: 'track_title', arguments: { tmdbId: 105, mediaType: 'movie', status: 'PLANNED' } });
      expect(tracked.isError).not.toBe(true);
      const entry = await prisma.trackedItem.findFirstOrThrow({ where: { user: { email: OWNER_EMAIL } } });
      const watched = await client.callTool({ name: 'update_watch_status', arguments: { trackedItemId: entry.id, status: 'COMPLETED' } });
      expect(watched.isError).not.toBe(true);
      const library = await client.callTool({ name: 'list_library', arguments: {} });
      expect(JSON.stringify(library.content)).toContain('COMPLETED');

      const result = await client.callTool({ name: 'create_marathon', arguments: { name: 'Science-fiction' } });
      expect(result.isError).not.toBe(true);
      const marathon = await prisma.list.findFirstOrThrow({ where: { name: 'Science-fiction', user: { email: OWNER_EMAIL } } });

      const add = { name: 'add_marathon_title', arguments: { listId: marathon.id, tmdbId: 105, mediaType: 'movie' } };
      expect((await client.callTool(add)).isError).not.toBe(true);
      expect((await client.callTool(add)).isError).not.toBe(true);
      expect(await prisma.listItem.count({ where: { listId: marathon.id } })).toBe(1);

      const crossRead = await client.callTool({ name: 'get_marathon', arguments: { listId: otherListId } });
      const crossWrite = await client.callTool({ name: add.name, arguments: { ...add.arguments, listId: otherListId } });
      expect(crossRead.isError).toBe(true);
      expect(crossWrite.isError).toBe(true);
      expect(JSON.stringify(crossRead.content)).toContain('LIST_NOT_FOUND');
      expect(JSON.stringify(crossWrite.content)).toContain('LIST_NOT_FOUND');
      expect(await prisma.listItem.count({ where: { listId: otherListId } })).toBe(0);
    } finally {
      await client.close();
    }
  });

  it('mixes individual seasons and films, exposes ordered viewing progress, and preserves season identities in exports', async () => {
    const show = await prisma.show.create({
      data: {
        tmdbId: 1399, title: 'Une série', metadataSyncedAt: new Date(),
        seasons: { create: [
          { seasonNumber: 0, title: 'Spéciaux' },
          { seasonNumber: 1, title: 'Saison 1', episodes: { create: [
            { episodeNumber: 1, runtimeMinutes: 45 },
            { episodeNumber: 2, runtimeMinutes: 40 },
          ] } },
          { seasonNumber: 2, title: 'Saison 2', episodes: { create: { episodeNumber: 1 } } },
        ] },
      },
    });
    const season = await prisma.season.findFirstOrThrow({
      where: { showId: show.id, seasonNumber: 1 },
      include: { episodes: { orderBy: { episodeNumber: 'asc' } } },
    });
    const owner = await prisma.user.findUniqueOrThrow({ where: { email: OWNER_EMAIL } });
    const other = await prisma.user.findUniqueOrThrow({ where: { email: OTHER_EMAIL } });
    await prisma.episodeWatch.createMany({ data: [
      { userId: owner.id, episodeId: season.episodes[0]!.id },
      { userId: other.id, episodeId: season.episodes[1]!.id },
    ] });
    const list = await http().post('/api/v1/lists').set(auth(ownerSession)).send({ name: 'Saisons et films' }).expect(201);
    const listId = listResponseSchema.parse(list.body).id;
    const client = await connect(writeToken);
    try {
      const seasons = await client.callTool({ name: 'list_show_seasons', arguments: { tmdbId: 1399 } });
      expect(seasons.isError).not.toBe(true);
      expect(toolText(seasons)).toContain('"seasonNumber":0');
      const add = async (input: { tmdbId: number; mediaType: 'show' | 'movie'; seasonNumber?: number }) =>
        client.callTool({ name: 'add_marathon_title', arguments: { ...input, listId } });
      const firstSeason = { tmdbId: 1399, mediaType: 'show', seasonNumber: 1 } as const;
      expect((await client.callTool({ name: 'track_title', arguments: { tmdbId: 106, mediaType: 'movie', status: 'COMPLETED' } })).isError).not.toBe(true);
      expect((await add(firstSeason)).isError).not.toBe(true);
      expect((await add({ tmdbId: 106, mediaType: 'movie' })).isError).not.toBe(true);
      expect((await add({ ...firstSeason, seasonNumber: 2 })).isError).not.toBe(true);
      const duplicate = await add(firstSeason);
      expect(toolText(duplicate)).toContain('"created":false');
      expect((await add({ ...firstSeason, seasonNumber: 42 })).isError).toBe(true);
      expect((await add({ tmdbId: 106, mediaType: 'movie', seasonNumber: 1 })).isError).toBe(true);

      const detail = await http().get('/api/v1/lists/' + listId).set(auth(ownerSession)).expect(200);
      const { items } = listDetailResponseSchema.parse(detail.body);
      expect(items.map((item) => item.seasonNumber)).toEqual([1, undefined, 2]);
      expect(items[0]?.viewing).toEqual({ status: 'WATCHING', totalUnits: 2, watchedUnits: 1, knownMinutes: 85, missingDurationCount: 0 });
      expect(items[1]?.viewing).toMatchObject({ status: 'COMPLETED', watchedUnits: 1, knownMinutes: 116 });
      expect(items[2]?.viewing).toMatchObject({ status: 'PLANNED', watchedUnits: 0, missingDurationCount: 1 });
      const summary = await http().get('/api/v1/lists?progress=true').set(auth(ownerSession)).expect(200);
      expect(listListsResponseSchema.parse(summary.body).items.find((item) => item.id === listId)?.progress)
        .toEqual({ totalUnits: 4, watchedUnits: 2, partial: false });
      expect(listListsResponseSchema.parse(summary.body).items.every((item) => item.duration === undefined)).toBe(true);
      const withDuration = await http().get('/api/v1/lists?progress=true&duration=true').set(auth(ownerSession)).expect(200);
      expect(listListsResponseSchema.parse(withDuration.body).items.find((item) => item.id === listId)?.duration)
        .toEqual({ knownMinutes: 201, partial: true });
      const withoutProgress = await http().get('/api/v1/lists').set(auth(ownerSession)).expect(200);
      expect(listListsResponseSchema.parse(withoutProgress.body).items.every((item) => item.progress === undefined)).toBe(true);
      const otherSummary = await http().get('/api/v1/lists?progress=true').set(auth(otherSession)).expect(200);
      expect(listListsResponseSchema.parse(otherSummary.body).items.map((item) => item.id)).not.toContain(listId);
      await http().get('/api/v1/lists?progress=invalid').set(auth(ownerSession)).expect(400);
      expect((await http().get('/api/v1/lists/' + listId).set(auth(otherSession))).status).toBe(404);
      const mcpDetail = await client.callTool({ name: 'get_marathon', arguments: { listId } });
      expect(mcpDetail.isError).not.toBe(true);
      expect(toolText(mcpDetail)).toContain('"seasonNumber":2');

      const orderedItemIds = [items[2]!.id, items[1]!.id, items[0]!.id];
      expect((await client.callTool({ name: 'reorder_marathon_titles', arguments: { listId, orderedItemIds } })).isError).not.toBe(true);
      const exported = await http().get('/api/v1/auth/me/export').set(auth(ownerSession)).expect(200);
      const marathon = accountExportSchema.parse(exported.body).lists.find(({ name }) => name === 'Saisons et films');
      expect(marathon?.items.map(({ seasonNumber, tmdbId }) => [seasonNumber, tmdbId])).toEqual([[2, 1399], [undefined, 106], [1, 1399]]);
    } finally {
      await client.close();
    }
  });

  it('enforces expiry, account session invalidation and owner-scoped revocation', async () => {
    await http().delete('/api/v1/assistant/tokens/' + readTokenId).set(auth(otherSession)).expect(204);
    await http().get('/api/v1/mcp').set(auth(readToken)).expect(405);
    await http().delete('/api/v1/assistant/tokens/' + readTokenId).set(auth(ownerSession)).expect(204);
    await http().get('/api/v1/mcp').set(auth(readToken)).expect(401);

    const now = new Date();
    await prisma.assistantToken.update({ where: { id: writeTokenId }, data: { expiresAt: new Date(0) } });
    await http().get('/api/v1/mcp').set(auth(writeToken)).expect(401);
    await prisma.assistantToken.update({ where: { id: writeTokenId }, data: { expiresAt: new Date(now.getTime() + 60_000) } });
    await prisma.user.update({ where: { email: OWNER_EMAIL }, data: { sessionVersion: { increment: 1 } } });
    await http().get('/api/v1/mcp').set(auth(writeToken)).expect(401);
  });

  it('shares progress only by choice and makes a separate ordered copy without the owner’s viewing data', async () => {
    const coverImage = 'data:image/jpeg;base64,/9j/2Q==';
    const show = await prisma.show.create({
      data: { tmdbId: 3105, title: 'Une saga', posterPath: '/serie.jpg', metadataSyncedAt: new Date(), seasons: { create: {
        seasonNumber: 1, posterPath: '/saison.jpg', episodes: { create: [
          { episodeNumber: 1, runtimeMinutes: 45 }, { episodeNumber: 2, runtimeMinutes: 30 },
        ] },
      } } },
    });
    const episode = await prisma.episode.findFirstOrThrow({ where: { season: { showId: show.id }, episodeNumber: 1 } });
    const owner = await prisma.user.findUniqueOrThrow({ where: { email: OWNER_EMAIL } });
    await prisma.episodeWatch.create({ data: { userId: owner.id, episodeId: episode.id } });
    // Restore the owner session after the token-revocation test above.
    const signedIn = await http().post('/api/v1/auth/login').send({ email: OWNER_EMAIL, password: PASSWORD }).expect(200);
    const session = (signedIn.body as { accessToken: string }).accessToken;
    const created = await http().post('/api/v1/lists').set(auth(session))
      .send({ name: 'Soirée ouverte', description: 'Un film puis une saison.', coverImage }).expect(201);
    const { id } = listResponseSchema.parse(created.body);
    const management = '/api/v1/lists/' + id + '/share';
    await http().post('/api/v1/lists/' + id + '/items').set(auth(session)).send({ mediaType: 'movie', tmdbId: 106 }).expect(201);
    await http().post('/api/v1/lists/' + id + '/items').set(auth(session)).send({ mediaType: 'show', tmdbId: 3105, seasonNumber: 1 }).expect(201);
    await http().get('/api/v1/marathon-shares/' + id).expect(404);
    await http().get(management).expect(401);
    expect(marathonShareStatusSchema.parse((await http().get(management).set(auth(session)).expect(200)).body).shareId).toBeNull();
    await http().put(management).set(auth(otherSession)).send({ source: 'cloud', includeProgress: true }).expect(404);
    const published = await http().put(management).set(auth(session)).send({ source: 'cloud' }).expect(200);
    const { shareId } = marathonShareStatusSchema.parse(published.body);
    expect(shareId).not.toBeNull();
    const path = '/api/v1/marathon-shares/' + shareId;
    const publicResponse = await http().get(path).expect(200).expect('Cache-Control', 'no-store');
    const snapshot = sharedMarathonSchema.parse(publicResponse.body);
    expect(snapshot).toEqual({
      name: 'Soirée ouverte', description: 'Un film puis une saison.', duration: { knownMinutes: 191, partial: false },
      items: [
        { mediaType: 'movie', tmdbId: 106, title: 'Back to the Future' },
        { mediaType: 'show', tmdbId: 3105, title: 'Une saga', seasonNumber: 1 },
      ],
    });
    await prisma.movie.update({ where: { tmdbId: 106 }, data: { posterPath: '/film.jpg' } });
    const images = path + '?images=true';
    const readWithImages = async () => sharedMarathonSchema.parse((await http().get(images).expect(200)).body);
    const illustratedSnapshot = await readWithImages();
    expect(illustratedSnapshot).toEqual({
      ...snapshot,
      items: snapshot.items.map((item, index) => ({ ...item, posterPath: index === 0 ? '/film.jpg' : '/saison.jpg' })),
    });
    const readProgress = async () => sharedMarathonSchema.parse((await http().get(images + '&progress=true').expect(200)).body);
    expect(await readProgress()).toEqual(illustratedSnapshot);
    const refresh = (includeCover: boolean, includeProgress?: boolean) => http()
      .put(management + (includeProgress === undefined ? '?images=true' : '?images=true&progress=true'))
      .set(auth(session)).send({ source: 'cloud', includeCover, includeProgress }).expect(200);
    expect(marathonShareStatusSchema.parse((await refresh(true)).body)).toEqual({ shareId, includesCover: true });
    const status = await http().get(management + '?images=true').set(auth(session)).expect(200);
    expect(marathonShareStatusSchema.parse(status.body)).toEqual({ shareId, includesCover: true });
    expect(await readWithImages()).toEqual({ ...illustratedSnapshot, coverImage });
    expect(sharedMarathonSchema.parse((await http().get(path).expect(200)).body)).toEqual(snapshot);
    expect(marathonShareStatusSchema.parse((await refresh(true, true)).body))
      .toEqual({ shareId, includesCover: true, includesProgress: true });
    const fullStatus = await http().get(management + '?images=true&progress=true').set(auth(session)).expect(200);
    expect(marathonShareStatusSchema.parse(fullStatus.body)).toEqual({ shareId, includesCover: true, includesProgress: true });
    const privateList = listDetailResponseSchema.parse((await http().get('/api/v1/lists/' + id).set(auth(session)).expect(200)).body);
    const ownerProgress = privateList.items.map(({ viewing }) => ({
      watchedUnits: viewing!.watchedUnits, totalUnits: viewing!.totalUnits,
    }));
    expect(ownerProgress[1]).toEqual({ watchedUnits: 1, totalUnits: 2 });
    expect(await readProgress()).toEqual({ ...illustratedSnapshot, coverImage, ownerProgress });
    expect(await readWithImages()).toEqual({ ...illustratedSnapshot, coverImage });
    await http().put(path).set(auth(otherSession)).send({ ownerProgress }).expect(404);
    await http().post(path + '/copy').expect(401);
    await http().post('/api/v1/lists').set(auth(otherSession)).send({ name: snapshot.name }).expect(201);
    const copy = await http().post(path + '/copy').set(auth(otherSession)).expect(201);
    const { listId } = marathonShareCopySchema.parse(copy.body);
    expect(listId).not.toBe(id);
    expect(marathonShareCopySchema.parse((await http().post(path + '/copy').set(auth(otherSession)).expect(201)).body).listId).toBe(listId);
    const copied = listDetailResponseSchema.parse((await http().get('/api/v1/lists/' + listId).set(auth(otherSession)).expect(200)).body);
    expect(copied.name).toBe(snapshot.name + ' (2)');
    expect(copied.coverImage).toBe(coverImage);
    expect(copied.items.map(({ mediaType, seasonNumber, viewing }) => [mediaType, seasonNumber, viewing?.watchedUnits]))
      .toEqual([['movie', undefined, 0], ['show', 1, 0]]);
    expect(marathonShareStatusSchema.parse((await refresh(false, false)).body))
      .toEqual({ shareId, includesCover: false, includesProgress: false });
    expect(await readProgress()).toEqual(illustratedSnapshot);
    await http().patch('/api/v1/lists/' + listId).set(auth(otherSession)).send({ name: 'Copie privée' }).expect(200);
    expect(sharedMarathonSchema.parse((await http().get(path)).body).name).toBe(snapshot.name);
    await http().delete(management).set(auth(otherSession)).expect(204);
    await http().get(path).expect(200);
    await http().delete(management).set(auth(session)).expect(204);
    await http().get(path).expect(404);
    await http().get('/api/v1/lists/' + listId).set(auth(otherSession)).expect(200);
    const second = marathonShareStatusSchema.parse((await http().put(management).set(auth(session)).send({ source: 'cloud' }).expect(200)).body);
    expect(second.shareId).not.toBe(shareId);
    await http().delete('/api/v1/lists/' + id).set(auth(session)).expect(204);
    await http().get('/api/v1/marathon-shares/' + second.shareId).expect(404);
  });

  it('lets a local account publish selected catalog titles and revokes its links on account erasure', async () => {
    const local = await login('marathon-local@example.test');
    const coverBytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(68_900), Buffer.from([0xff, 0xd9])]);
    const coverImage = 'data:image/jpeg;base64,' + coverBytes.toString('base64');
    const movies = Array.from({ length: MAX_SHARED_MARATHON_ITEMS }, (_, index) => ({
      tmdbId: 3107 + index, title: 'Film local ' + index, runtimeMinutes: 95,
    }));
    await prisma.movie.createMany({ data: movies });
    const listId = '00000000-0000-4000-8000-000000003107';
    const management = '/api/v1/lists/' + listId + '/share';
    const publication = {
      source: 'local', name: 'Liste locale', description: null,
      items: movies.map(({ tmdbId }) => ({ mediaType: 'movie', tmdbId })),
    };
    await http().put(management).set(auth(local)).send({ ...publication, watchedUnits: 1 }).expect(400);
    await http().put(management).set(auth(local)).send({ ...publication, ownerProgress: [] }).expect(400);
    const ownerProgress = movies.map((_, index) => ({ totalUnits: 1, watchedUnits: index === 0 ? 1 : 0 }));
    await http().put(management).set(auth(local))
      .send({ ...publication, ownerProgress: [{ totalUnits: 1, watchedUnits: 2 }, ...ownerProgress.slice(1)] }).expect(400);
    const published = await http().put(management + '?images=true&progress=true').set(auth(local))
      .send({ ...publication, coverImage, ownerProgress }).expect(200);
    const { shareId, includesCover, includesProgress } = marathonShareStatusSchema.parse(published.body);
    expect([includesCover, includesProgress]).toEqual([true, true]);
    const path = '/api/v1/marathon-shares/' + shareId;
    const snapshot = sharedMarathonSchema.parse((await http().get(path + '?images=true&progress=true').expect(200)).body);
    expect(snapshot.duration.knownMinutes).toBe(95 * movies.length);
    expect(snapshot.items).toHaveLength(movies.length);
    expect(snapshot.coverImage).toBe(coverImage);
    expect(snapshot.ownerProgress).toEqual(ownerProgress);
    const exported = accountExportSchema.parse((await http().get('/api/v1/auth/me/export?shareProgress=true').set(auth(local)).expect(200)).body);
    expect(exported.sharedMarathons).toEqual([snapshot]);
    const legacy = accountExportSchema.parse((await http().get('/api/v1/auth/me/export').set(auth(local)).expect(200)).body);
    expect(legacy.sharedMarathons?.[0]?.ownerProgress).toBeUndefined();
    await http().post(path + '/copy').set(auth(local)).expect(403);
    await http().delete('/api/v1/auth/me').set(auth(local)).send({ password: PASSWORD }).expect(204);
    await http().get(path).expect(404);
  });
});
