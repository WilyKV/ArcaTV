import { z } from 'zod';

/**
 * Stable, machine-readable error codes for the `referrals` module. Mirrors the
 * other module error enums; apps/web branches on `code` rather than parsing
 * human-readable strings.
 */
export const ReferralErrorCode = {
  /** No user owns the submitted referral code. */
  REFERRAL_CODE_NOT_FOUND: 'REFERRAL_CODE_NOT_FOUND',
  /** The caller has already redeemed a code — redemption is one-shot. */
  REFERRAL_ALREADY_SET: 'REFERRAL_ALREADY_SET',
  /** The caller submitted their own code. */
  REFERRAL_SELF: 'REFERRAL_SELF',
} as const;

export type ReferralErrorCode = (typeof ReferralErrorCode)[keyof typeof ReferralErrorCode];

export const referralErrorCodeSchema = z.nativeEnum(ReferralErrorCode);
