import { All, Controller, ForbiddenException, Req, Res, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Request, Response } from 'express';

import { Public } from '../common/auth/public.decorator.js';
import { AssistantTokensService } from './assistant-tokens.service.js';
import { McpTools } from './mcp-tools.js';

@Controller('mcp')
export class McpController {
  constructor(
    private readonly tokens: AssistantTokensService,
    private readonly tools: McpTools,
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

    response.setHeader('WWW-Authenticate', 'Bearer realm="ArcaTV MCP"');
    const principal = await this.tokens.authenticate(request.headers.authorization);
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
}
