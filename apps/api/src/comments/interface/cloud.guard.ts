import { CanActivate, ExecutionContext, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';

import { CloudAccessPolicy } from '../../account/domain/cloud-access-policy.js';
import { CLOUD_STATUS, type CloudStatusPort } from '../application/ports/cloud-status.port.js';

/**
 * Cloud-entitlement guard, layered on top of the global JwtAuthGuard (which
 * has already validated the bearer token and attached `request.user.userId`).
 * Comments are a cloud (subscription) feature: the frontend hides the UI for
 * non-cloud accounts, but that is cosmetic — this guard is the authoritative
 * server-side gate so a non-subscriber cannot reach the endpoints with a raw
 * request and a valid JWT.
 *
 * Denies with 403 (not the anti-enumeration 404): cloud access is an account
 * TIER, not a per-resource ownership check — a 403 here leaks nothing about
 * any specific comment. Mirrors `AdminGuard`'s rationale.
 */
@Injectable()
export class CloudGuard implements CanActivate {
  constructor(
    @Inject(CLOUD_STATUS) private readonly cloudStatus: CloudStatusPort,
    private readonly policy: CloudAccessPolicy,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request & { user?: { userId: string } }>();
    const userId = request.user?.userId;
    if (userId === undefined) {
      throw new ForbiddenException('Cloud subscription required');
    }
    const entitlement = await this.cloudStatus.findEntitlement(userId);
    if (entitlement === null || !this.policy.isCloudEnabled(entitlement.email, entitlement.isAdmin)) {
      throw new ForbiddenException('Cloud subscription required');
    }
    return true;
  }
}
