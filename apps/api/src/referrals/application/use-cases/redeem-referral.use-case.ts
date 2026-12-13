import { ReferralAlreadySetError, ReferralCodeNotFoundError, ReferralSelfError } from '../../domain/errors.js';
import type { ReferralRepositoryPort } from '../ports/referral-repository.port.js';

/**
 * Backs `POST /api/v1/referrals/redeem`. One-shot: a user who already has a
 * referrer is rejected (REFERRAL_ALREADY_SET); an unknown code is
 * REFERRAL_CODE_NOT_FOUND; redeeming your own code is REFERRAL_SELF.
 */
export interface RedeemReferralInput {
  userId: string;
  code: string;
}

export interface RedeemReferralUseCaseDeps {
  repository: Pick<ReferralRepositoryPort, 'getSelf' | 'findUserIdByCode' | 'setReferrer'>;
}

export class RedeemReferralUseCase {
  constructor(private readonly deps: RedeemReferralUseCaseDeps) {}

  async execute(input: RedeemReferralInput): Promise<void> {
    const self = await this.deps.repository.getSelf(input.userId);
    if (self !== null && self.referredById !== null) {
      throw new ReferralAlreadySetError();
    }

    const referrerId = await this.deps.repository.findUserIdByCode(input.code);
    if (referrerId === null) {
      throw new ReferralCodeNotFoundError();
    }
    if (referrerId === input.userId) {
      throw new ReferralSelfError();
    }

    const set = await this.deps.repository.setReferrer(input.userId, referrerId);
    if (!set) {
      // Lost a race — a referrer was set concurrently.
      throw new ReferralAlreadySetError();
    }
  }
}
