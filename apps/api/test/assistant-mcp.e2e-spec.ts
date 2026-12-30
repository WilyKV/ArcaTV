import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { VersioningType, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { ZodValidationPipe } from 'nestjs-zod';
import request from 'supertest';
import { assistantTokenListSchema, createdAssistantTokenSchema, listResponseSchema } from '@arcatv/shared';

import { AppModule } from '../src/app.module.js';
import { TmdbHttpClient } from '../src/catalog/infrastructure/tmdb-http-client.js';
import { ProblemDetailsFilter } from '../src/common/filters/problem-details.filter.js';

const PASSWORD = 'Test-Only-Horse-43!';
const OWNER_EMAIL = 'assistant-owner@example.test';
const OTHER_EMAIL = 'assistant-other@example.test';

function auth(token: string): { Authorization: string } {
  return { Authorization: 'Bearer ' + token };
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
      expect(tools.map((tool) => tool.name).sort()).toEqual(['get_marathon', 'list_library', 'list_marathons', 'search_titles']);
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
});
