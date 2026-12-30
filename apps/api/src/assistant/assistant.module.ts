import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';

import { AccountModule } from '../account/interface/account.module.js';
import { CatalogModule } from '../catalog/interface/catalog.module.js';
import { PrismaModule } from '../common/prisma/prisma.module.js';
import { THROTTLER_CONFIG } from '../common/throttler/throttler.config.js';
import { ListsModule } from '../lists/interface/lists.module.js';
import { TrackingModule } from '../tracking/interface/tracking.module.js';
import { AssistantAccountsService } from './assistant-accounts.service.js';
import { AssistantOAuthController } from './assistant-oauth.controller.js';
import { AssistantOAuthService } from './assistant-oauth.service.js';
import { AssistantOAuthClients } from './oauth-clients.service.js';
import { AssistantOAuthConfig } from './oauth.config.js';
import { AssistantTokensController } from './assistant-tokens.controller.js';
import { AssistantTokensService } from './assistant-tokens.service.js';
import { McpController } from './mcp.controller.js';
import { McpTools } from './mcp-tools.js';

@Module({
  imports: [AccountModule, CatalogModule, ListsModule, TrackingModule, PrismaModule, ThrottlerModule.forRoot(THROTTLER_CONFIG)],
  controllers: [AssistantTokensController, AssistantOAuthController, McpController],
  providers: [
    AssistantAccountsService, AssistantTokensService, AssistantOAuthClients,
    AssistantOAuthConfig, AssistantOAuthService, McpTools,
  ],
  exports: [AssistantOAuthConfig, AssistantOAuthService],
})
export class AssistantModule {}
