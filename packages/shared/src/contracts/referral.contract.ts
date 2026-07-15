import { z } from 'zod';

/**
 * Contracts for the `referrals` module ("parrainage"). Each user has a unique,
 * shareable code (generated lazily server-side) and may redeem exactly one
 * other user's code — recording who referred them. Strict user isolation
 * (ADR-0009): the authenticated id always comes from `@CurrentUser()`, never
 * the body. `.strict()` everywhere.
 */

export const REFERRAL_CODE_MIN_LENGTH = 4;
export const REFERRAL_CODE_MAX_LENGTH = 32;

/** A referral code as typed by a user: trimmed, upper-cased, bounded. */
export const referralCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .min(REFERRAL_CODE_MIN_LENGTH)
  .max(REFERRAL_CODE_MAX_LENGTH);

// ---------------------------------------------------------------------------
// GET /api/v1/referrals/me — the caller's own referral status.
// ---------------------------------------------------------------------------

export const referralStatusResponseSchema = z
  .object({
    /** The caller's own shareable code. */
    code: z.string(),
    /** How many users the caller has referred. */
    referredCount: z.number().int().nonnegative(),
    /** Whether the caller has already redeemed someone's code (one-shot). */
    hasReferrer: z.boolean(),
  })
  .strict();

export type ReferralStatusResponse = z.infer<typeof referralStatusResponseSchema>;

// ---------------------------------------------------------------------------
// POST /api/v1/referrals/redeem — redeem another user's code (once).
// ---------------------------------------------------------------------------

export const redeemReferralSchema = z
  .object({
    code: referralCodeSchema,
  })
  .strict();

export type RedeemReferral = z.infer<typeof redeemReferralSchema>;
