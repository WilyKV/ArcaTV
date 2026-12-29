import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';

import { AccountModule } from '../account/interface/account.module.js';
import { CatalogModule } from '../catalog/interface/catalog.module.js';
import { PrismaModule } from '../common/prisma/prisma.module.js';
import { THROTTLER_CONFIG } from '../common/throttler/throttler.config.js';
import { ListsModule } from '../lists/interface/lists.module.js';
import { TrackingModule } from '../tracking/interface/tracking.module.js';
import { AssistantTokensController } from './assistant-tokens.controller.js';
import { AssistantTokensService } from './assistant-tokens.service.js';
import { McpController } from './mcp.controller.js';
import { McpTools } from './mcp-tools.js';

@Module({
  imports: [AccountModule, CatalogModule, ListsModule, TrackingModule, PrismaModule, ThrottlerModule.forRoot(THROTTLER_CONFIG)],
  controllers: [AssistantTokensController, McpController],
  providers: [AssistantTokensService, McpTools],
})
export class AssistantModule {}
