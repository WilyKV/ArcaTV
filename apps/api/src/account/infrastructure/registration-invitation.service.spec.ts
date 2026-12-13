import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { ConfigService } from '@nestjs/config';

import { EmailAllowlistPolicy } from '../domain/email-allowlist-policy.js';
import { RegistrationInvitationService } from './registration-invitation.service.js';

const config = new ConfigService({ JWT_ACCESS_SECRET: 'fake-invitation-unit-test-key-length-32' });
const guest = 'invited@example.test';
const anotherGuest = 'other@example.test';

describe('registration invitation', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('requires an unexpired invitation for the exact authorized email', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-13T21:00:00Z'));
    const invitations = new RegistrationInvitationService(config, new EmailAllowlistPolicy([guest, anotherGuest]));
    const token = invitations.issue(guest)?.token;
    expect(token).toBeDefined();
    expect(invitations.permits(guest, undefined)).toBe(false);
    expect(invitations.permits(anotherGuest, token)).toBe(false);
    expect(invitations.issue('outsider@example.test')).toBeNull();
    expect(invitations.permits(guest.toUpperCase(), token)).toBe(true);

    jest.setSystemTime(new Date('2026-12-15T21:00:00Z'));
    expect(invitations.permits(guest, token)).toBe(false);
  });

  it('allows ordinary registrations in an unrestricted local instance', () => {
    const invitations = new RegistrationInvitationService(config, new EmailAllowlistPolicy([]));
    expect(invitations.permits(guest, undefined)).toBe(true);
    expect(invitations.issue(guest)).toBeNull();
  });
});
