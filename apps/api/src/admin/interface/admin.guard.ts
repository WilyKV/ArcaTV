import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import type { Request } from 'express';

import { PrismaAdminRepository } from '../infrastructure/prisma-admin.repository.js';

/**
 * Admin-only guard, layered on top of the global JwtAuthGuard (which has already
 * validated the bearer token and attached `request.user.userId`). Denies any
 * non-admin with 403 — admin routes are not per-resource IDOR surfaces, so a
 * plain Forbidden (not the anti-enumeration 404) is the right signal here.
 */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly adminRepository: PrismaAdminRepository) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request & { user?: { userId: string } }>();
    const userId = request.user?.userId;
    if (userId === undefined || !(await this.adminRepository.isAdmin(userId))) {
      throw new ForbiddenException('Admin access required');
    }
    return true;
  }
}
