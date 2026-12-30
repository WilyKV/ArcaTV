import { All, Controller, ForbiddenException, Req, Res, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { InvalidTokenError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Request, Response } from 'express';

import { Public } from '../common/auth/public.decorator.js';
import { AssistantOAuthService, isAssistantOAuthToken } from './assistant-oauth.service.js';
import { AssistantOAuthConfig, OAUTH_RESOURCE_METADATA_PATH } from './oauth.config.js';
import { AssistantTokensService, type AssistantPrincipal } from './assistant-tokens.service.js';
import { McpTools } from './mcp-tools.js';

@Controller('mcp')
export class McpController {
  constructor(
    private readonly tokens: AssistantTokensService,
    private readonly tools: McpTools,
    private readonly oauth: AssistantOAuthService,
    private readonly oauthConfig: AssistantOAuthConfig,
    private readonly config: ConfigService,
  ) {}

  // This route uses a dedicated MCP credential, never an ArcaTV session JWT.
  @All()
  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @SkipThrottle({
    'catalog-search': true,
    'catalog-detail': true,
    'tracking-mutation': true,
    'favorites-mutation': true,
    'lists-mutation': true,
    'ratings-mutation': true,
    'import-mutation': true,
  })
  async handle(@Req() request: Request, @Res() response: Response): Promise<void> {
    response.setHeader('Cache-Control', 'no-store');
    const origin = request.headers.origin;
    if (origin !== undefined && origin !== this.config.get<string>('CORS_ORIGIN')) {
      throw new ForbiddenException('Invalid origin');
    }

    response.setHeader('WWW-Authenticate',
      'Bearer realm="ArcaTV MCP", resource_metadata="' + this.oauthConfig.issuer + OAUTH_RESOURCE_METADATA_PATH + '"');
    const principal = await this.authenticate(request.headers.authorization);
    response.removeHeader('WWW-Authenticate');

    // Stateless MCP does not open a GET stream or maintain deletable sessions.
    if (request.method !== 'POST') {
      response.setHeader('Allow', 'POST');
      response.status(405).end();
      return;
    }

    const server = this.tools.createServer(principal);
    const transport = new StreamableHTTPServerTransport({
      enableJsonResponse: true,
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(request, response, request.body);
    } finally {
      await server.close();
    }
  }

  private async authenticate(header: string | undefined): Promise<AssistantPrincipal> {
    const token = /^Bearer ([A-Za-z0-9_-]+)$/i.exec(header ?? '')?.[1];
    if (token === undefined || !isAssistantOAuthToken(token)) return this.tokens.authenticate(header);
    try {
      return (await this.oauth.verifyAccessToken(token)).extra;
    } catch (error) {
      if (!(error instanceof InvalidTokenError)) throw error;
      throw new UnauthorizedException('Invalid or expired OAuth access token');
    }
  }
}
