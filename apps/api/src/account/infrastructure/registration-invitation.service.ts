import { createHmac, timingSafeEqual } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { EmailAllowlistPolicy } from '../domain/email-allowlist-policy.js';

const invitationLifetimeSeconds = 48 * 60 * 60;
const tokenFormat = /^(\d{10})\.([A-Za-z0-9_-]{43})$/u;

@Injectable()
export class RegistrationInvitationService {
  constructor(
    private readonly config: ConfigService,
    private readonly allowedEmails: EmailAllowlistPolicy,
  ) {}

  issue(email: string): { token: string; expiresAt: string } | null {
    if (!this.allowedEmails.isRestricted() || !this.allowedEmails.isAllowed(email)) return null;
    const expires = Math.floor(Date.now() / 1000) + invitationLifetimeSeconds;
    return {
      token: `${expires}.${this.sign(email, expires).toString('base64url')}`,
      expiresAt: new Date(expires * 1000).toISOString(),
    };
  }

  permits(email: string, token: string | undefined): boolean {
    if (!this.allowedEmails.isRestricted()) return true;
    if (!this.allowedEmails.isAllowed(email) || token === undefined) return false;
    const match = tokenFormat.exec(token);
    if (!match?.[1] || !match[2]) return false;
    const expires = Number(match[1]);
    if (expires <= Math.floor(Date.now() / 1000)) return false;
    const signature = Buffer.from(match[2], 'base64url');
    return timingSafeEqual(signature, this.sign(email, expires));
  }

  private sign(email: string, expires: number): Buffer {
    const key = this.config.getOrThrow<string>('JWT_ACCESS_SECRET');
    return createHmac('sha256', key)
      .update(`arcatv-registration-v1\n${expires}\n${email.trim().toLowerCase()}`)
      .digest();
  }
}
