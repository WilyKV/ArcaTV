import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

/**
 * Thin Nest-lifecycle wrapper around PrismaClient. Deliberately does *not*
 * force a connection on module init: PrismaClient already connects lazily on
 * its first query, and other modules wired into the same composition root
 * (e.g. the health check) must be able to start even when no DATABASE_URL is
 * configured. Only disconnection is tied to the Nest lifecycle, so shutdown
 * is always clean when a connection *was* opened.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
