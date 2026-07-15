/**
 * Persistence port for the `referrals` module. All lookups/mutations are
 * scoped by `userId` where relevant (ADR-0009). `trySaveCode` returns false on
 * a unique-collision so the use-case can retry with a fresh code.
 */
export interface ReferralSelf {
  referralCode: string | null;
  referredById: string | null;
}

export interface ReferralRepositoryPort {
  getSelf(userId: string): Promise<ReferralSelf | null>;
  countReferred(userId: string): Promise<number>;
  /** Persist a freshly-generated code only if the user still has none; false on unique collision. */
  trySaveCode(userId: string, code: string): Promise<boolean>;
  findUserIdByCode(code: string): Promise<string | null>;
  /** Set the referrer only if not already set; returns false if it was already set (race). */
  setReferrer(userId: string, referrerId: string): Promise<boolean>;
}

export const REFERRAL_REPOSITORY = Symbol('REFERRAL_REPOSITORY');
