import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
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

import { AppModule } from '../src/app.module.js';
import { mountAssistantOAuth } from '../src/assistant/oauth-http.js';
import { ProblemDetailsFilter } from '../src/common/filters/problem-details.filter.js';

const PASSWORD = 'Test-Only-Horse-43!';
const ISSUER = 'http://127.0.0.1:3080';
const RESOURCE = ISSUER + '/api/v1/mcp';
const REDIRECT = 'http://127.0.0.1:1465/callback';
const OWNER_EMAIL = 'oauth-owner@example.test';
const OTHER_EMAIL = 'oauth-other@example.test';
const OAUTH = '/api/v1/oauth';
const CONSENT = '/api/v1/assistant/oauth/consent/';

function auth(token: string): { Authorization: string } {
  return { Authorization: 'Bearer ' + token };
}

interface TokenResponse {
  access_token: string;
  refresh_token: string;
  scope: string;
}

describe('ArcaTV MCP OAuth', () => {
  let container: StartedPostgreSqlContainer | undefined;
  let prisma: PrismaClient;
  let app: INestApplication;
  let ownerSession: string;
  let otherSession: string;
  let clientId: string;

  function http(): ReturnType<typeof request> {
    return request(app.getHttpServer() as Parameters<typeof request>[0]);
  }

  async function login(email: string): Promise<string> {
    await http().post('/api/v1/auth/register')
      .send({ email, displayName: 'Test utilisateur', password: PASSWORD }).expect(201);
    const response = await http().post('/api/v1/auth/login').send({ email, password: PASSWORD }).expect(200);
    return (response.body as { accessToken: string }).accessToken;
  }

  async function start(scope = 'mcp:read mcp:write') {
    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const launch = await http().get(OAUTH + '/authorize').query({
      client_id: clientId, redirect_uri: REDIRECT, state: 'test-client-state', scope, resource: RESOURCE,
      response_type: 'code', code_challenge_method: 'S256', code_challenge: challenge,
    }).expect(302);
    const path = new URL(String(launch.headers['location'])).pathname;
    const requestId = path.split('/').at(-1)!;
    const rawCookies: unknown = launch.headers['set-cookie'];
    const firstCookie: unknown = Array.isArray(rawCookies) ? rawCookies[0] : rawCookies;
    if (typeof firstCookie !== 'string') throw new Error('Missing consent cookie');
    return { verifier, requestId, cookie: firstCookie.split(';')[0]! };
  }

  async function approve(flow: Awaited<ReturnType<typeof start>>, decision: 'read' | 'write') {
    const approved = await http().post(CONSENT + flow.requestId).set(auth(ownerSession)).set('Cookie', flow.cookie)
      .send({ decision }).expect(200);
    return new URL((approved.body as { redirectUrl: string }).redirectUrl);
  }

  function exchange(code: string, verifier: string, redirectUri = REDIRECT, resource = RESOURCE) {
    return http().post(OAUTH + '/token').type('form').send({
      grant_type: 'authorization_code', client_id: clientId,
      code, code_verifier: verifier, redirect_uri: redirectUri, resource,
    });
  }

  function refresh(refreshToken: string, scope?: string) {
    return http().post(OAUTH + '/token').type('form').send({
      grant_type: 'refresh_token', client_id: clientId, refresh_token: refreshToken, resource: RESOURCE,
      ...(scope === undefined ? {} : { scope }),
    });
  }

  async function connect(token: string): Promise<Client> {
    const client = new Client({ name: 'ArcaTV OAuth e2e', version: '1.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL('/api/v1/mcp', await app.getUrl()), {
      requestInit: { headers: auth(token) },
    }));
    return client;
  }

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:16-alpine')
      .withDatabase('arcatv_test').withUsername('arcatv').withPassword('arcatv').start();
    const databaseUrl = container.getConnectionUri();
    process.env['DATABASE_URL'] = databaseUrl;
    process.env['JWT_ACCESS_SECRET'] = 'oauth-e2e-session-secret-for-tests-only';
    process.env['MCP_PUBLIC_ORIGIN'] = ISSUER;
    process.env['CORS_ORIGIN'] = 'http://127.0.0.1:5181';
    delete process.env['AUTH_ALLOWED_EMAILS'];
    execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
      cwd: fileURLToPath(new URL('../', import.meta.url)), env: { ...process.env, DATABASE_URL: databaseUrl }, stdio: 'inherit',
    });

    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    mountAssistantOAuth(app);
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    app.useGlobalPipes(new ZodValidationPipe());
    app.useGlobalFilters(new ProblemDetailsFilter());
    await app.listen(0, '127.0.0.1');

    ownerSession = await login(OWNER_EMAIL);
    otherSession = await login(OTHER_EMAIL);
    await prisma.user.updateMany({ where: { email: { in: [OWNER_EMAIL, OTHER_EMAIL] } }, data: { isAdmin: true } });

    // Codex can bind a different ephemeral loopback port on each login.
    const registration = await http().post(OAUTH + '/register')
      .send({ token_endpoint_auth_method: 'none', redirect_uris: ['http://127.0.0.1:6457/callback'] }).expect(201);
    clientId = (registration.body as { client_id: string }).client_id;
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await prisma?.$disconnect();
    await container?.stop();
  });

  it('advertises discovery and scopes, validates callbacks, and includes the issuer on OAuth errors', async () => {
    const rejected = await http().post('/api/v1/mcp').send({}).expect(401);
    expect(rejected.headers['www-authenticate']).toContain(ISSUER + '/.well-known/oauth-protected-resource/api/v1/mcp');
    const metadata = await http().get('/.well-known/oauth-authorization-server').expect(200);
    expect(metadata.body).toMatchObject({
      issuer: ISSUER, code_challenge_methods_supported: ['S256'], authorization_response_iss_parameter_supported: true,
    });
    const protectedResource = await http().get('/.well-known/oauth-protected-resource/api/v1/mcp').expect(200);
    expect(protectedResource.body).toMatchObject({ resource: RESOURCE, authorization_servers: [ISSUER] });

    await http().post(OAUTH + '/register').send({
      token_endpoint_auth_method: 'none', redirect_uris: ['https://unrelated.example.test/callback'],
    }).expect(400);
    await http().post(OAUTH + '/register').send({
      token_endpoint_auth_method: 'none', redirect_uris: ['https://chatgpt.com/connector_platform_oauth_redirect'],
    }).expect(201);
    await http().get(OAUTH + '/authorize').query({ client_id: clientId, redirect_uri: REDIRECT.replace('/callback', '/elsewhere') }).expect(400);

    const refused = await http().get(OAUTH + '/authorize').query({
      client_id: clientId, redirect_uri: REDIRECT, response_type: 'code', code_challenge: 'challenge',
      code_challenge_method: 'plain', state: 'client-state',
    }).expect(302);
    const redirected = new URL(String(refused.headers['location']));
    expect(redirected.searchParams.get('iss')).toBe(ISSUER);
    expect(redirected.searchParams.get('error')).toBe('invalid_request');
  });

  it('binds one-time approval to the browser and exact callback, and enforces PKCE, audience and read-only access', async () => {
    const flow = await start('mcp:read');
    await http().get(CONSENT + flow.requestId).set('Cookie', flow.cookie).expect(401);
    await http().get(CONSENT + flow.requestId).set(auth(ownerSession)).expect(404);
    await http().post(CONSENT + flow.requestId).set(auth(ownerSession)).set('Cookie', flow.cookie)
      .send({ decision: 'write' }).expect(403);

    const callback = await approve(flow, 'read');
    const code = callback.searchParams.get('code')!;
    expect(callback.searchParams.get('state')).toBe('test-client-state');
    expect(callback.searchParams.get('iss')).toBe(ISSUER);
    await http().post(CONSENT + flow.requestId).set(auth(ownerSession)).set('Cookie', flow.cookie)
      .send({ decision: 'read' }).expect(404);

    await exchange(code, randomBytes(32).toString('base64url')).expect(400);
    await exchange(code, flow.verifier, 'http://127.0.0.1:1999/callback').expect(400);
    await exchange(code, flow.verifier, REDIRECT, ISSUER + '/another-api').expect(400);
    const response = await exchange(code, flow.verifier).expect(200);
    const tokens = response.body as TokenResponse;
    expect(tokens.scope).toBe('mcp:read');
    await exchange(code, flow.verifier).expect(400);
    await refresh(tokens.refresh_token, 'mcp:write').expect(400);

    const mcp = await connect(tokens.access_token);
    try {
      expect((await mcp.listTools()).tools.map((tool) => tool.name)).not.toContain('create_marathon');
      await http().get('/api/v1/auth/me').set(auth(tokens.access_token)).expect(401);
    } finally {
      await mcp.close();
    }
  });

  it('returns an OAuth denial without granting tokens', async () => {
    const flow = await start();
    const denied = await http().post(CONSENT + flow.requestId).set(auth(ownerSession)).set('Cookie', flow.cookie)
      .send({ decision: 'deny' }).expect(200);
    const callback = new URL((denied.body as { redirectUrl: string }).redirectUrl);
    expect(callback.searchParams.get('error')).toBe('access_denied');
    expect(callback.searchParams.get('state')).toBe('test-client-state');
    expect(callback.searchParams.get('iss')).toBe(ISSUER);
    expect(callback.searchParams.get('code')).toBeNull();
  });

  it('renews access unattended and revokes a grant if a consumed refresh credential is reused', async () => {
    const flow = await start();
    const callback = await approve(flow, 'write');
    const response = await exchange(callback.searchParams.get('code')!, flow.verifier).expect(200);
    const tokens = response.body as TokenResponse;
    const mcp = await connect(tokens.access_token);
    try {
      const result = await mcp.callTool({ name: 'create_marathon', arguments: { name: 'Curling du dimanche' } });
      expect(result.isError).not.toBe(true);
      expect(await prisma.list.count({ where: { name: 'Curling du dimanche', user: { email: OWNER_EMAIL } } })).toBe(1);
    } finally {
      await mcp.close();
    }
    const refreshed = await refresh(tokens.refresh_token).expect(200);
    const next = refreshed.body as TokenResponse;
    expect(next.refresh_token).not.toBe(tokens.refresh_token);
    await http().get('/api/v1/mcp').set(auth(next.access_token)).expect(405);
    await refresh(tokens.refresh_token).expect(400);
    await http().get('/api/v1/mcp').set(auth(next.access_token)).expect(401);
    await refresh(next.refresh_token).expect(400);
  });

  it('limits connection settings and revocation to the account that confirmed', async () => {
    const flow = await start();
    const callback = await approve(flow, 'write');
    const response = await exchange(callback.searchParams.get('code')!, flow.verifier).expect(200);
    const tokens = response.body as TokenResponse;
    const settings = await http().get('/api/v1/assistant/oauth/connections').set(auth(ownerSession)).expect(200);
    const connections = (settings.body as { connections: Array<{ id: string; access: string }> }).connections;
    const connection = connections.find(({ access }) => access === 'write')!;
    expect(settings.text).not.toContain(tokens.access_token);
    expect(settings.text).not.toContain(tokens.refresh_token);
    const other = await http().get('/api/v1/assistant/oauth/connections').set(auth(otherSession)).expect(200);
    expect(other.body).toEqual({ connections: [] });
    const url = '/api/v1/assistant/oauth/connections/' + connection.id;
    await http().delete(url).set(auth(otherSession)).expect(204);
    await http().get('/api/v1/mcp').set(auth(tokens.access_token)).expect(405);
    await http().delete(url).set(auth(ownerSession)).expect(204);
    await http().get('/api/v1/mcp').set(auth(tokens.access_token)).expect(401);
    await refresh(tokens.refresh_token).expect(400);
  });
});
