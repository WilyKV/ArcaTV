import { Injectable } from '@nestjs/common';
import type { OAuthRegisteredClientsStore } from '@modelcontextprotocol/sdk/server/auth/clients.js';
import { InvalidClientMetadataError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import type { OAuthClientInformationFull } from '@modelcontextprotocol/sdk/shared/auth.js';

import { PrismaService } from '../common/prisma/prisma.service.js';

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

export function approvedCallback(value: string): { registeredUri: string; name: string } {
  if (value.length > 240 || !URL.canParse(value)) throw new InvalidClientMetadataError('Invalid redirect URI');
  const url = new URL(value);
  if (url.username || url.password || url.search || url.hash) throw new InvalidClientMetadataError('Invalid redirect URI');

  if (url.protocol === 'http:' && LOOPBACK.has(url.hostname) && /^\/callback(?:\/[A-Za-z0-9_-]{1,128})?$/.test(url.pathname)) {
    // Native apps choose an ephemeral port. The SDK only relaxes the port when it matches the other URI components.
    url.port = '';
    return { registeredUri: url.href, name: 'Assistant local' };
  }

  if (url.origin === 'https://chatgpt.com' &&
      (url.pathname === '/connector_platform_oauth_redirect' || /^\/connector\/oauth\/[A-Za-z0-9_-]{1,128}$/.test(url.pathname))) {
    return { registeredUri: url.href, name: 'ChatGPT' };
  }

  throw new InvalidClientMetadataError('The redirect URI is not supported');
}

function clientInfo(row: { id: string; name: string; redirectUri: string; createdAt: Date }): OAuthClientInformationFull {
  return {
    client_id: row.id,
    client_id_issued_at: Math.floor(row.createdAt.getTime() / 1000),
    client_name: row.name,
    redirect_uris: [row.redirectUri],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  };
}

@Injectable()
export class AssistantOAuthClients implements OAuthRegisteredClientsStore {
  constructor(private readonly prisma: PrismaService) {}

  async getClient(clientId: string): Promise<OAuthClientInformationFull | undefined> {
    if (!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(clientId)) return undefined;
    const client = await this.prisma.assistantOAuthClient.findUnique({ where: { id: clientId } });
    return client === null ? undefined : clientInfo(client);
  }

  async registerClient(input: Omit<OAuthClientInformationFull, 'client_id' | 'client_id_issued_at'>): Promise<OAuthClientInformationFull> {
    const [redirect] = input.redirect_uris;
    if (input.token_endpoint_auth_method !== 'none' || redirect === undefined || input.redirect_uris.length !== 1) {
      throw new InvalidClientMetadataError('Register one redirect URI for a public client using PKCE');
    }

    const { registeredUri, name } = approvedCallback(redirect);
    const client = await this.prisma.assistantOAuthClient.upsert({
      where: { redirectUri: registeredUri },
      create: { redirectUri: registeredUri, name },
      update: {},
    });
    return { ...clientInfo(client), redirect_uris: [redirect] };
  }
}
