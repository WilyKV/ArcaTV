import { ReferralErrorCode } from '@arcatv/shared';

/**
 * Domain error vocabulary for the `referrals` module — each class carries a
 * stable `code` (@arcatv/shared) and an explicit `this.name`, mirroring the
 * other modules' error classes.
 */
export class ReferralCodeNotFoundError extends Error {
  readonly code = ReferralErrorCode.REFERRAL_CODE_NOT_FOUND;

  constructor() {
    super('No user owns that referral code.');
    this.name = 'ReferralCodeNotFoundError';
  }
}

export class ReferralAlreadySetError extends Error {
  readonly code = ReferralErrorCode.REFERRAL_ALREADY_SET;

  constructor() {
    super('A referral has already been redeemed for this account.');
    this.name = 'ReferralAlreadySetError';
  }
}

export class ReferralSelfError extends Error {
  readonly code = ReferralErrorCode.REFERRAL_SELF;

  constructor() {
    super('You cannot redeem your own referral code.');
    this.name = 'ReferralSelfError';
  }
}
