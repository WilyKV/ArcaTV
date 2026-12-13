import { describe, expect, it, jest } from '@jest/globals';

import { ReferralAlreadySetError, ReferralCodeNotFoundError, ReferralSelfError } from '../../domain/errors.js';
import type { ReferralRepositoryPort } from '../ports/referral-repository.port.js';
import { RedeemReferralUseCase } from './redeem-referral.use-case.js';

type Deps = Pick<ReferralRepositoryPort, 'getSelf' | 'findUserIdByCode' | 'setReferrer'>;

function makeDeps(overrides: Partial<Deps> = {}): Deps {
  return {
    getSelf: jest.fn<ReferralRepositoryPort['getSelf']>().mockResolvedValue({ referralCode: 'MINE1234', referredById: null }),
    findUserIdByCode: jest.fn<ReferralRepositoryPort['findUserIdByCode']>().mockResolvedValue('referrer'),
    setReferrer: jest.fn<ReferralRepositoryPort['setReferrer']>().mockResolvedValue(true),
    ...overrides,
  };
}

describe('RedeemReferralUseCase', () => {
  it('sets the referrer for a valid code', async () => {
    const setReferrer = jest.fn<ReferralRepositoryPort['setReferrer']>().mockResolvedValue(true);
    const deps = makeDeps({ setReferrer });
    const useCase = new RedeemReferralUseCase({ repository: deps });

    await useCase.execute({ userId: 'u1', code: 'FRIEND01' });

    expect(setReferrer).toHaveBeenCalledWith('u1', 'referrer');
  });

  it('rejects when the caller already has a referrer (one-shot)', async () => {
    const deps = makeDeps({
      getSelf: jest.fn<ReferralRepositoryPort['getSelf']>().mockResolvedValue({ referralCode: 'MINE1234', referredById: 'x' }),
    });
    const useCase = new RedeemReferralUseCase({ repository: deps });

    await expect(useCase.execute({ userId: 'u1', code: 'FRIEND01' })).rejects.toBeInstanceOf(ReferralAlreadySetError);
  });

  it('rejects an unknown code', async () => {
    const deps = makeDeps({
      findUserIdByCode: jest.fn<ReferralRepositoryPort['findUserIdByCode']>().mockResolvedValue(null),
    });
    const useCase = new RedeemReferralUseCase({ repository: deps });

    await expect(useCase.execute({ userId: 'u1', code: 'NOPE0000' })).rejects.toBeInstanceOf(ReferralCodeNotFoundError);
  });

  it('rejects redeeming your own code', async () => {
    const deps = makeDeps({
      findUserIdByCode: jest.fn<ReferralRepositoryPort['findUserIdByCode']>().mockResolvedValue('u1'),
    });
    const useCase = new RedeemReferralUseCase({ repository: deps });

    await expect(useCase.execute({ userId: 'u1', code: 'MINE1234' })).rejects.toBeInstanceOf(ReferralSelfError);
  });
});
