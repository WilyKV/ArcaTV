import { createHash, randomBytes } from 'node:crypto';

import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { assistantAccessSchema, type AssistantAccess, type AssistantTokenInfo } from '@arcatv/shared';
import { InvalidGrantError, InvalidRequestError, InvalidScopeError, InvalidTargetError, InvalidTokenError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import type { AuthorizationParams, OAuthServerProvider } from '@modelcontextprotocol/sdk/server/auth/provider.js';
import type { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js';
import type { OAuthClientInformationFull, OAuthTokenRevocationRequest, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import type { Prisma } from '@prisma/client';
import type { Response } from 'express';

import { PrismaService } from '../common/prisma/prisma.service.js';
import { AssistantAccountsService, assistantAccountSelect } from './assistant-accounts.service.js';
import {
  AssistantOAuthConfig, CONSENT_API_PATH, CONSENT_PAGE_PATH, MCP_READ_SCOPE, MCP_SCOPES, MCP_WRITE_SCOPE,
} from './oauth.config.js';
import { AssistantOAuthClients, approvedCallback } from './oauth-clients.service.js';

const CONSENT_TTL_MS = 10 * 60 * 1000;
const CODE_TTL_MS = 2 * 60 * 1000;
const ACCESS_TTL_SECONDS = 15 * 60;
const INACTIVE_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const ACCESS_PREFIX = 'arct_oat_';
const REFRESH_PREFIX = 'arct_ort_';
const CODE_PREFIX = 'arct_oac_';
const SECRET_BODY = /^[A-Za-z0-9_-]{43}$/;

export const isAssistantOAuthToken = (token: string): boolean => token.startsWith(ACCESS_PREFIX);
export const consentCookieName = (requestId: string): string => 'arct_consent_' + requestId.slice(0, 20);

function randomSecret(prefix = ''): string {
  return prefix + randomBytes(32).toString('base64url');
}

function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function includesWrite(scopes: string[]): boolean {
  const requested = scopes.filter((scope) => scope !== '');
  if (requested.some((scope) => !MCP_SCOPES.includes(scope))) throw new InvalidScopeError('Unsupported scope');
  return requested.includes(MCP_WRITE_SCOPE);
}

function tokenMaterial() {
  const now = Date.now();
  return {
    accessToken: randomSecret(ACCESS_PREFIX),
    refreshToken: randomSecret(REFRESH_PREFIX),
    accessExpiresAt: new Date(now + ACCESS_TTL_SECONDS * 1000),
    expiresAt: new Date(now + INACTIVE_TTL_MS),
  };
}

function oauthTokens(material: ReturnType<typeof tokenMaterial>, access: string): OAuthTokens {
  return {
    access_token: material.accessToken,
    token_type: 'Bearer',
    expires_in: ACCESS_TTL_SECONDS,
    refresh_token: material.refreshToken,
    scope: access === 'write' ? MCP_SCOPES.join(' ') : MCP_READ_SCOPE,
  };
}

@Injectable()
export class AssistantOAuthService implements OAuthServerProvider {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AssistantAccountsService,
    readonly clientsStore: AssistantOAuthClients,
    private readonly config: AssistantOAuthConfig,
  ) {}

  async authorize(client: OAuthClientInformationFull, params: AuthorizationParams, response: Response): Promise<void> {
    this.checkAudience(params.resource);
    // Revalidate the canonical callback after SDK matching, which allows native apps to vary their port.
    approvedCallback(params.redirectUri);
    if (!SECRET_BODY.test(params.codeChallenge) || (params.state?.length ?? 0) > 512) {
      throw new InvalidRequestError('Invalid authorization request');
    }
    const requestedScopes = params.scopes?.filter(Boolean) ?? [];
    const canWrite = requestedScopes.length === 0 || includesWrite(requestedScopes);
    const requestId = randomSecret();
    const browserSecret = randomSecret();

    await this.prisma.$transaction([
      this.prisma.assistantOAuthRequest.deleteMany({ where: { expiresAt: { lte: new Date() } } }),
      this.prisma.assistantOAuthGrant.deleteMany({ where: { expiresAt: { lte: new Date() } } }),
      this.prisma.assistantOAuthRequest.create({
        data: {
          digest: digest(requestId), browserDigest: digest(browserSecret),
          clientId: client.client_id, redirectUri: params.redirectUri, audience: this.config.resource,
          state: params.state ?? null, challenge: params.codeChallenge, canWrite,
          expiresAt: new Date(Date.now() + CONSENT_TTL_MS),
        },
      }),
    ]);
    response.cookie(consentCookieName(requestId), browserSecret, {
      httpOnly: true, secure: this.config.issuer.startsWith('https:'), sameSite: 'lax',
      path: CONSENT_API_PATH, maxAge: CONSENT_TTL_MS,
    });
    const destination = new URL(CONSENT_PAGE_PATH + '/' + requestId, this.config.uiOrigin);
    response.redirect(302, destination.href);
  }

  async getConsent(userId: string, requestId: string, browserSecret: string | undefined) {
    await this.accounts.requireAccount(userId);
    const request = await this.pending(requestId, browserSecret);
    return { clientName: request.client.name, canWrite: request.canWrite };
  }

  async decide(
    userId: string, requestId: string, browserSecret: string | undefined, decision: AssistantAccess | 'deny',
  ): Promise<{ redirectUrl: string }> {
    const account = await this.accounts.requireAccount(userId);
    const request = await this.pending(requestId, browserSecret);
    const where = { digest: request.digest, expiresAt: { gt: new Date() }, codeDigest: null };
    const callback = new URL(request.redirectUri);
    if (request.state !== null) callback.searchParams.set('state', request.state);
    callback.searchParams.set('iss', this.config.issuer);

    if (decision === 'deny') {
      const canceled = await this.prisma.assistantOAuthRequest.deleteMany({ where });
      if (canceled.count !== 1) throw new NotFoundException('Authorization request expired');
      callback.searchParams.set('error', 'access_denied');
      return { redirectUrl: callback.href };
    }
    if (decision === 'write' && !request.canWrite) throw new ForbiddenException('Write access was not requested');

    const code = randomSecret(CODE_PREFIX);
    const approved = await this.prisma.assistantOAuthRequest.updateMany({
      where,
      data: {
        codeDigest: digest(code), userId, sessionVersion: account.sessionVersion,
        grantedAccess: decision, expiresAt: new Date(Date.now() + CODE_TTL_MS),
      },
    });
    if (approved.count !== 1) throw new NotFoundException('Authorization request expired');
    callback.searchParams.set('code', code);
    return { redirectUrl: callback.href };
  }

  async challengeForAuthorizationCode(client: OAuthClientInformationFull, code: string): Promise<string> {
    const entry = await this.prisma.assistantOAuthRequest.findFirst({
      where: this.codeWhere(client, code), select: { challenge: true },
    });
    if (entry === null) throw new InvalidGrantError('Invalid or expired code');
    return entry.challenge;
  }

  // The SDK validates the PKCE verifier before invoking this method.
  async exchangeAuthorizationCode(
    client: OAuthClientInformationFull, code: string, _verifier?: string, redirectUri?: string, resource?: URL,
  ): Promise<OAuthTokens> {
    this.checkAudience(resource);
    const tokens = tokenMaterial();
    return this.prisma.$transaction(async (tx) => {
      const where = this.codeWhere(client, code);
      const entry = await tx.assistantOAuthRequest.findFirst({
        where, include: { user: { select: assistantAccountSelect } },
      });
      if (!entry?.user || entry.grantedAccess === null || entry.redirectUri !== redirectUri ||
          entry.sessionVersion !== entry.user.sessionVersion || !this.accounts.isEligible(entry.user)) {
        throw new InvalidGrantError('Invalid or expired code');
      }
      const claimed = await tx.assistantOAuthRequest.deleteMany({ where });
      if (claimed.count !== 1) throw new InvalidGrantError('Invalid or expired code');

      await tx.assistantOAuthGrant.create({
        data: {
          clientId: client.client_id, userId: entry.user.id,
          access: entry.grantedAccess, audience: entry.audience, sessionVersion: entry.user.sessionVersion,
          accessDigest: digest(tokens.accessToken), accessExpiresAt: tokens.accessExpiresAt, expiresAt: tokens.expiresAt,
          refreshTokens: { create: { digest: digest(tokens.refreshToken), expiresAt: tokens.expiresAt } },
        },
      });
      return oauthTokens(tokens, entry.grantedAccess);
    });
  }

  async exchangeRefreshToken(
    client: OAuthClientInformationFull, refreshToken: string, scopes?: string[], resource?: URL,
  ): Promise<OAuthTokens> {
    this.checkAudience(resource);
    if (!validSecret(refreshToken, REFRESH_PREFIX)) throw new InvalidGrantError('Invalid or expired refresh token');

    const now = new Date();
    const tokens = tokenMaterial();
    const result = await this.prisma.$transaction(async (tx) => {
      const row = await tx.assistantOAuthRefresh.findUnique({
        where: { digest: digest(refreshToken) }, include: { grant: { include: { user: { select: assistantAccountSelect } } } },
      });
      if (!row || row.grant.clientId !== client.client_id || row.expiresAt <= now || row.grant.expiresAt <= now ||
          row.grant.audience !== this.config.resource || row.grant.sessionVersion !== row.grant.user.sessionVersion ||
          !this.accounts.isEligible(row.grant.user)) return null;

      if (row.usedAt !== null) {
        await tx.assistantOAuthGrant.deleteMany({ where: { id: row.grantId } });
        return null;
      }

      const access = scopes === undefined ? row.grant.access : (includesWrite(scopes) ? 'write' : 'read');
      if (access === 'write' && row.grant.access !== 'write') throw new InvalidScopeError('Scope exceeds the approved access');

      // Take the grant lock before writing its credentials, in the same order as revocation.
      const updated = await tx.assistantOAuthGrant.updateMany({
        where: { id: row.grantId, accessDigest: row.grant.accessDigest, expiresAt: { gt: now } },
        data: { access, accessDigest: digest(tokens.accessToken), accessExpiresAt: tokens.accessExpiresAt, expiresAt: tokens.expiresAt },
      });
      const claimed = updated.count === 1 ? await tx.assistantOAuthRefresh.updateMany({
        where: { digest: row.digest, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now },
      }) : null;
      if (claimed?.count !== 1) {
        await tx.assistantOAuthGrant.deleteMany({ where: { id: row.grantId } });
        return null;
      }
      await tx.assistantOAuthRefresh.create({
        data: { grantId: row.grantId, digest: digest(tokens.refreshToken), expiresAt: tokens.expiresAt },
      });
      await tx.assistantOAuthRefresh.deleteMany({ where: { grantId: row.grantId, expiresAt: { lte: now } } });
      return oauthTokens(tokens, access);
    });

    if (result === null) throw new InvalidGrantError('Invalid or expired refresh token');
    return result;
  }

  async verifyAccessToken(token: string): Promise<AuthInfo & { extra: { userId: string; access: AssistantAccess } }> {
    if (!validSecret(token, ACCESS_PREFIX)) throw new InvalidTokenError('Invalid or expired access token');
    const grant = await this.prisma.assistantOAuthGrant.findUnique({
      where: { accessDigest: digest(token) }, include: { user: { select: assistantAccountSelect } },
    });
    const now = new Date();
    if (!grant || grant.accessExpiresAt <= now || grant.expiresAt <= now || grant.audience !== this.config.resource ||
        grant.sessionVersion !== grant.user.sessionVersion || !this.accounts.isEligible(grant.user)) {
      throw new InvalidTokenError('Invalid or expired access token');
    }
    const access = assistantAccessSchema.parse(grant.access);
    return {
      token, clientId: grant.clientId,
      scopes: access === 'write' ? MCP_SCOPES : [MCP_READ_SCOPE],
      expiresAt: Math.floor(grant.accessExpiresAt.getTime() / 1000),
      resource: new URL(grant.audience),
      extra: { userId: grant.userId, access },
    };
  }

  async revokeToken(client: OAuthClientInformationFull, request: OAuthTokenRevocationRequest): Promise<void> {
    if (validSecret(request.token, ACCESS_PREFIX)) {
      await this.prisma.assistantOAuthGrant.deleteMany({ where: { clientId: client.client_id, accessDigest: digest(request.token) } });
    } else if (validSecret(request.token, REFRESH_PREFIX)) {
      await this.prisma.assistantOAuthGrant.deleteMany({
        where: { clientId: client.client_id, refreshTokens: { some: { digest: digest(request.token) } } },
      });
    }
  }

  async listConnections(userId: string): Promise<AssistantTokenInfo[]> {
    const account = await this.accounts.requireAccount(userId);
    const rows = await this.prisma.assistantOAuthGrant.findMany({
      where: { userId, audience: this.config.resource, sessionVersion: account.sessionVersion, expiresAt: { gt: new Date() } },
      include: { client: true }, orderBy: { createdAt: 'desc' },
    });
    return rows.map(({ id, access, client, createdAt, expiresAt }) => ({
      id, label: client.name, access: assistantAccessSchema.parse(access),
      createdAt: createdAt.toISOString(), expiresAt: expiresAt.toISOString(),
    }));
  }

  async revokeConnection(userId: string, id: string): Promise<void> {
    await this.prisma.assistantOAuthGrant.deleteMany({ where: { userId, id } });
  }

  private async pending(requestId: string, browserSecret: string | undefined) {
    if (browserSecret === undefined || !SECRET_BODY.test(browserSecret)) throw new NotFoundException('Authorization request expired');
    const request = await this.prisma.assistantOAuthRequest.findFirst({
      where: { digest: digest(requestId), browserDigest: digest(browserSecret), expiresAt: { gt: new Date() }, codeDigest: null },
      include: { client: true },
    });
    if (request === null) throw new NotFoundException('Authorization request expired');
    return request;
  }

  private checkAudience(resource: URL | undefined): void {
    if (resource !== undefined && resource.href !== this.config.resource) throw new InvalidTargetError('Unsupported MCP resource');
  }

  private codeWhere(client: OAuthClientInformationFull, code: string): Prisma.AssistantOAuthRequestWhereInput {
    if (!validSecret(code, CODE_PREFIX)) throw new InvalidGrantError('Invalid or expired code');
    return { clientId: client.client_id, codeDigest: digest(code), audience: this.config.resource, expiresAt: { gt: new Date() } };
  }
}

function validSecret(value: string, prefix: string): boolean {
  return value.startsWith(prefix) && SECRET_BODY.test(value.slice(prefix.length));
}
