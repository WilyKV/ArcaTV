import { createHash, randomBytes } from 'node:crypto';

import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { assistantAccessSchema, assistantTokenInfoSchema, type AssistantAccess, type AssistantTokenInfo } from '@arcatv/shared';

import { CloudAccessPolicy } from '../account/domain/cloud-access-policy.js';
import { EmailAllowlistPolicy } from '../account/domain/email-allowlist-policy.js';
import { PrismaService } from '../common/prisma/prisma.service.js';

const TOKEN_PREFIX = 'arct_mcp_';
const TOKEN_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

const accountSelect = { id: true, email: true, isAdmin: true, deletedAt: true, sessionVersion: true } as const;
const tokenMetadataSelect = { id: true, label: true, access: true, createdAt: true, expiresAt: true } as const;

interface AssistantAccount {
  id: string;
  email: string;
  isAdmin: boolean;
  deletedAt: Date | null;
  sessionVersion: number;
}

export interface AssistantPrincipal {
  readonly userId: string;
  readonly access: AssistantAccess;
}

function digest(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function serialize(row: { id: string; label: string; access: string; createdAt: Date; expiresAt: Date }): AssistantTokenInfo {
  return assistantTokenInfoSchema.parse({
    ...row,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
  });
}

@Injectable()
export class AssistantTokensService {
  private readonly allowedEmails: EmailAllowlistPolicy;

  constructor(
    private readonly prisma: PrismaService,
    private readonly cloudAccess: CloudAccessPolicy,
    config: ConfigService,
  ) {
    this.allowedEmails = EmailAllowlistPolicy.fromCsv(config.get<string>('AUTH_ALLOWED_EMAILS'));
  }

  async list(userId: string): Promise<AssistantTokenInfo[]> {
    const account = await this.requireAccount(userId);
    const rows = await this.prisma.assistantToken.findMany({
      where: { userId, sessionVersion: account.sessionVersion, expiresAt: { gt: new Date() } },
      select: tokenMetadataSelect,
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(serialize);
  }

  async create(userId: string, input: { label: string; access: AssistantAccess }): Promise<AssistantTokenInfo & { token: string }> {
    const account = await this.requireAccount(userId);
    const token = TOKEN_PREFIX + randomBytes(32).toString('base64url');
    const row = await this.prisma.assistantToken.create({
      data: {
        userId,
        label: input.label,
        access: input.access,
        digest: digest(token),
        sessionVersion: account.sessionVersion,
        expiresAt: new Date(Date.now() + TOKEN_LIFETIME_MS),
      },
      select: tokenMetadataSelect,
    });
    return { ...serialize(row), token };
  }

  async revoke(userId: string, tokenId: string): Promise<void> {
    await this.prisma.assistantToken.deleteMany({ where: { id: tokenId, userId } });
  }

  async authenticate(header: string | undefined): Promise<AssistantPrincipal> {
    const token = /^Bearer (arct_mcp_[A-Za-z0-9_-]{43})$/i.exec(header ?? '')?.[1];
    if (token === undefined) throw new UnauthorizedException('Invalid or expired assistant token');

    const row = await this.prisma.assistantToken.findUnique({
      where: { digest: digest(token) },
      select: { access: true, expiresAt: true, sessionVersion: true, user: { select: accountSelect } },
    });
    if (row === null || row.expiresAt <= new Date() || row.sessionVersion !== row.user.sessionVersion ||
        !this.isEligible(row.user)) {
      throw new UnauthorizedException('Invalid or expired assistant token');
    }

    return { userId: row.user.id, access: assistantAccessSchema.parse(row.access) };
  }

  private isEligible(account: AssistantAccount): boolean {
    return account.deletedAt === null && this.allowedEmails.isAllowed(account.email) &&
      this.cloudAccess.isCloudEnabled(account.email, account.isAdmin);
  }

  private async requireAccount(userId: string): Promise<AssistantAccount> {
    const account = await this.prisma.user.findUnique({ where: { id: userId }, select: accountSelect });
    if (account === null || !this.isEligible(account)) throw new ForbiddenException('Assistant access requires cloud storage');
    return account;
  }
}
