import type { INestApplication } from '@nestjs/common';
import { authorizationHandler } from '@modelcontextprotocol/sdk/server/auth/handlers/authorize.js';
import { clientRegistrationHandler } from '@modelcontextprotocol/sdk/server/auth/handlers/register.js';
import { revocationHandler } from '@modelcontextprotocol/sdk/server/auth/handlers/revoke.js';
import { tokenHandler } from '@modelcontextprotocol/sdk/server/auth/handlers/token.js';
import type { NextFunction, Request, Response } from 'express';

import { AssistantOAuthService } from './assistant-oauth.service.js';
import {
  AssistantOAuthConfig, MCP_SCOPES, OAUTH_PATH, OAUTH_RESOURCE_METADATA_PATH, OAUTH_SERVER_METADATA_PATH,
} from './oauth.config.js';

function discovery(data: object) {
  return (req: Request, res: Response): void => {
    res.setHeader('Cache-Control', 'no-store');
    res.removeHeader('Access-Control-Allow-Credentials');
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD');
      res.status(405).end();
      return;
    }
    res.json(data);
  };
}

export function mountAssistantOAuth(app: INestApplication): void {
  const config = app.get(AssistantOAuthConfig);
  const provider = app.get(AssistantOAuthService);
  const base = config.issuer + OAUTH_PATH;
  app.use(OAUTH_SERVER_METADATA_PATH, discovery({
    issuer: config.issuer,
    authorization_endpoint: base + '/authorize',
    token_endpoint: base + '/token',
    registration_endpoint: base + '/register',
    revocation_endpoint: base + '/revoke',
    grant_types_supported: ['authorization_code', 'refresh_token'],
    response_types_supported: ['code'],
    code_challenge_methods_supported: ['S256'],
    authorization_response_iss_parameter_supported: true,
    token_endpoint_auth_methods_supported: ['none'],
    revocation_endpoint_auth_methods_supported: ['none'],
    scopes_supported: MCP_SCOPES,
  }));

  const resourceMetadata = discovery({
    resource: config.resource, authorization_servers: [config.issuer],
    bearer_methods_supported: ['header'], resource_name: 'ArcaTV', scopes_supported: MCP_SCOPES,
  });
  app.use(OAUTH_RESOURCE_METADATA_PATH, resourceMetadata);
  app.use('/.well-known/oauth-protected-resource', resourceMetadata);
  const authorize = authorizationHandler({ provider });
  app.use(OAUTH_PATH + '/authorize', (req: Request, res: Response, next: NextFunction) => {
    // The SDK validates the callback before redirecting OAuth errors to it.
    // Bind those errors to the issuer too, just like consent results.
    const location = res.location.bind(res);
    res.location = (url: string): Response => {
      const target = new URL(url, config.issuer);
      if (target.searchParams.has('error') || target.searchParams.has('code')) {
        target.searchParams.set('iss', config.issuer);
      }
      return location(target.href);
    };
    authorize(req, res, next);
  });
  app.use(OAUTH_PATH + '/token', tokenHandler({ provider }));
  app.use(OAUTH_PATH + '/register', clientRegistrationHandler({ clientsStore: provider.clientsStore }));
  app.use(OAUTH_PATH + '/revoke', revocationHandler({ provider }));
}
