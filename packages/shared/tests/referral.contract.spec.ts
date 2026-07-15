import { describe, expect, it } from 'vitest';

import {
  redeemReferralSchema,
  referralCodeSchema,
  referralStatusResponseSchema,
} from '../src/contracts/referral.contract.js';
import { ReferralErrorCode, referralErrorCodeSchema } from '../src/enums/referral-error-code.enum.js';

describe('referralCodeSchema', () => {
  it('trims and upper-cases a valid code', () => {
    const parsed = referralCodeSchema.safeParse('  abc123  ');
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data).toBe('ABC123');
  });

  it('rejects a too-short code', () => {
    expect(referralCodeSchema.safeParse('ab').success).toBe(false);
  });
});

describe('redeemReferralSchema', () => {
  it('accepts a normalized code and rejects extra fields', () => {
    expect(redeemReferralSchema.safeParse({ code: 'FRIEND01' }).success).toBe(true);
    expect(redeemReferralSchema.safeParse({ code: 'FRIEND01', userId: 'x' }).success).toBe(false);
  });
});

describe('referralStatusResponseSchema', () => {
  it('accepts a full status shape', () => {
    expect(
      referralStatusResponseSchema.safeParse({ code: 'ABC12345', referredCount: 2, hasReferrer: true }).success,
    ).toBe(true);
  });
});

describe('referralErrorCodeSchema', () => {
  it('accepts the module error codes', () => {
    expect(referralErrorCodeSchema.safeParse(ReferralErrorCode.REFERRAL_SELF).success).toBe(true);
    expect(referralErrorCodeSchema.safeParse(ReferralErrorCode.REFERRAL_ALREADY_SET).success).toBe(true);
  });
});
