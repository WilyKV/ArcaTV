import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export const MCP_READ_SCOPE = 'mcp:read';
export const MCP_WRITE_SCOPE = 'mcp:write';
export const MCP_SCOPES = [MCP_READ_SCOPE, MCP_WRITE_SCOPE];
export const OAUTH_PATH = '/api/v1/oauth';
export const MCP_PATH = '/api/v1/mcp';
export const OAUTH_RESOURCE_METADATA_PATH = '/.well-known/oauth-protected-resource' + MCP_PATH;
export const OAUTH_SERVER_METADATA_PATH = '/.well-known/oauth-authorization-server';
export const CONSENT_PAGE_PATH = '/assistant/autoriser';
export const CONSENT_API_PATH = '/api/v1/assistant/oauth';

function parseOrigin(value: string): string {
  const url = new URL(value);
  const localHttp = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((!localHttp && url.protocol !== 'https:') || url.pathname !== '/' ||
      url.username || url.password || url.search || url.hash) {
    throw new Error('OAuth requires a configured HTTPS origin or an HTTP loopback origin for development');
  }
  return url.origin;
}

@Injectable()
export class AssistantOAuthConfig {
  readonly issuer: string;
  readonly uiOrigin: string;
  readonly resource: string;

  constructor(config: ConfigService) {
    const origins = config.get<string>('CORS_ORIGIN') ?? 'http://localhost:5181';
    this.uiOrigin = parseOrigin(origins.split(',')[0]!.trim());
    const production = config.get<string>('NODE_ENV') === 'production';
    const port = config.get<number>('API_PORT_INTERNAL') ?? 3000;
    const configuredIssuer = config.get<string>('MCP_PUBLIC_ORIGIN')?.trim();
    this.issuer = parseOrigin(configuredIssuer || (production ? this.uiOrigin : 'http://localhost:' + String(port)));
    if (production && !this.issuer.startsWith('https://')) throw new Error('Production OAuth issuer requires HTTPS');
    this.resource = this.issuer + MCP_PATH;
  }
}
