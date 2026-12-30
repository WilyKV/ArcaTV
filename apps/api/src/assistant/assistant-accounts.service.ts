import { ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { CloudAccessPolicy } from '../account/domain/cloud-access-policy.js';
import { EmailAllowlistPolicy } from '../account/domain/email-allowlist-policy.js';
import { PrismaService } from '../common/prisma/prisma.service.js';

export const assistantAccountSelect = { id: true, email: true, isAdmin: true, deletedAt: true, sessionVersion: true } as const;

export interface AssistantAccount {
  id: string;
  email: string;
  isAdmin: boolean;
  deletedAt: Date | null;
  sessionVersion: number;
}

@Injectable()
export class AssistantAccountsService {
  private readonly allowedEmails: EmailAllowlistPolicy;

  constructor(
    private readonly prisma: PrismaService,
    private readonly cloudAccess: CloudAccessPolicy,
    config: ConfigService,
  ) {
    this.allowedEmails = EmailAllowlistPolicy.fromCsv(config.get<string>('AUTH_ALLOWED_EMAILS'));
  }

  isEligible(account: AssistantAccount): boolean {
    return account.deletedAt === null && this.allowedEmails.isAllowed(account.email) &&
      this.cloudAccess.isCloudEnabled(account.email, account.isAdmin);
  }

  async requireAccount(userId: string): Promise<AssistantAccount> {
    const account = await this.prisma.user.findUnique({ where: { id: userId }, select: assistantAccountSelect });
    if (account === null || !this.isEligible(account)) throw new ForbiddenException('Assistant access requires cloud storage');
    return account;
  }
}
