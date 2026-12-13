import type { ExecutionContext } from '@nestjs/common';
import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, jest } from '@jest/globals';

import { CloudAccessPolicy } from '../../account/domain/cloud-access-policy.js';
import type { CloudStatusPort } from '../application/ports/cloud-status.port.js';
import { CloudGuard } from './cloud.guard.js';

function contextFor(user: { userId: string } | undefined): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

describe('CloudGuard', () => {
  it('allows an admin account (isAdmin=true)', async () => {
    const cloudStatus: CloudStatusPort = {
      findEntitlement: jest.fn<CloudStatusPort['findEntitlement']>().mockResolvedValue({ email: 'a@b.c', isAdmin: true }),
    };
    const guard = new CloudGuard(cloudStatus, new CloudAccessPolicy([]));

    await expect(guard.canActivate(contextFor({ userId: 'u1' }))).resolves.toBe(true);
  });

  it('allows an account whose email is in the AUTH_ADMIN_EMAILS allowlist', async () => {
    const cloudStatus: CloudStatusPort = {
      findEntitlement: jest
        .fn<CloudStatusPort['findEntitlement']>()
        .mockResolvedValue({ email: 'cloud@arcatv.app', isAdmin: false }),
    };
    const guard = new CloudGuard(cloudStatus, new CloudAccessPolicy(['cloud@arcatv.app']));

    await expect(guard.canActivate(contextFor({ userId: 'u1' }))).resolves.toBe(true);
  });

  it('denies a non-cloud account with 403', async () => {
    const cloudStatus: CloudStatusPort = {
      findEntitlement: jest
        .fn<CloudStatusPort['findEntitlement']>()
        .mockResolvedValue({ email: 'plain@user.com', isAdmin: false }),
    };
    const guard = new CloudGuard(cloudStatus, new CloudAccessPolicy([]));

    await expect(guard.canActivate(contextFor({ userId: 'u1' }))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('denies when the account is unknown/soft-deleted (entitlement null)', async () => {
    const cloudStatus: CloudStatusPort = {
      findEntitlement: jest.fn<CloudStatusPort['findEntitlement']>().mockResolvedValue(null),
    };
    const guard = new CloudGuard(cloudStatus, new CloudAccessPolicy(['whatever@x.y']));

    await expect(guard.canActivate(contextFor({ userId: 'ghost' }))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('denies when there is no authenticated user on the request', async () => {
    const findEntitlement = jest.fn<CloudStatusPort['findEntitlement']>();
    const guard = new CloudGuard({ findEntitlement }, new CloudAccessPolicy([]));

    await expect(guard.canActivate(contextFor(undefined))).rejects.toBeInstanceOf(ForbiddenException);
    expect(findEntitlement).not.toHaveBeenCalled();
  });
});
