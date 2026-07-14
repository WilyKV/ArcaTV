import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../common/prisma/prisma.service.js';

/**
 * Persists cloud-launch waiting-list sign-ups. Idempotent per e-mail via
 * `upsert` on the unique `email` (ADR-0010): re-submitting the same address is a
 * silent no-op, so the endpoint never reveals whether it was already present.
 */
@Injectable()
export class PrismaWaitlistRepository {
  constructor(private readonly prisma: PrismaService) {}

  async save(email: string, locale: string | null): Promise<void> {
    await this.prisma.waitlistSignup.upsert({
      where: { email },
      create: { email, locale },
      update: {},
    });
  }
}
