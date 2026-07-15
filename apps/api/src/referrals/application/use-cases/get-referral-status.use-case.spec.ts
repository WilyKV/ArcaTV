import { describe, expect, it, jest } from '@jest/globals';

import type { ReferralCodeGeneratorPort } from '../ports/referral-code-generator.port.js';
import type { ReferralRepositoryPort } from '../ports/referral-repository.port.js';
import { GetReferralStatusUseCase } from './get-referral-status.use-case.js';

function makeRepo(overrides: Partial<ReferralRepositoryPort> = {}): ReferralRepositoryPort {
  return {
    getSelf: jest.fn<ReferralRepositoryPort['getSelf']>(),
    countReferred: jest.fn<ReferralRepositoryPort['countReferred']>().mockResolvedValue(0),
    trySaveCode: jest.fn<ReferralRepositoryPort['trySaveCode']>().mockResolvedValue(true),
    findUserIdByCode: jest.fn<ReferralRepositoryPort['findUserIdByCode']>(),
    setReferrer: jest.fn<ReferralRepositoryPort['setReferrer']>().mockResolvedValue(true),
    ...overrides,
  };
}

const generator: ReferralCodeGeneratorPort = { generate: () => 'CODE1234' };

describe('GetReferralStatusUseCase', () => {
  it('returns the existing code, referred count and referrer flag', async () => {
    const repo = makeRepo({
      getSelf: jest.fn<ReferralRepositoryPort['getSelf']>().mockResolvedValue({ referralCode: 'ABC12345', referredById: 'u2' }),
      countReferred: jest.fn<ReferralRepositoryPort['countReferred']>().mockResolvedValue(3),
    });
    const useCase = new GetReferralStatusUseCase({ repository: repo, codeGenerator: generator });

    const status = await useCase.execute('u1');

    expect(status).toEqual({ code: 'ABC12345', referredCount: 3, hasReferrer: true });
  });

  it('generates and saves a code when the user has none yet', async () => {
    const trySaveCode = jest.fn<ReferralRepositoryPort['trySaveCode']>().mockResolvedValue(true);
    const repo = makeRepo({
      getSelf: jest.fn<ReferralRepositoryPort['getSelf']>().mockResolvedValue({ referralCode: null, referredById: null }),
      trySaveCode,
    });
    const useCase = new GetReferralStatusUseCase({ repository: repo, codeGenerator: generator });

    const status = await useCase.execute('u1');

    expect(status.code).toBe('CODE1234');
    expect(status.hasReferrer).toBe(false);
    expect(trySaveCode).toHaveBeenCalledWith('u1', 'CODE1234');
  });

  it('re-reads the persisted code when a save collides (concurrent allocation)', async () => {
    const getSelf = jest
      .fn<ReferralRepositoryPort['getSelf']>()
      .mockResolvedValueOnce({ referralCode: null, referredById: null })
      .mockResolvedValueOnce({ referralCode: 'RACEWON1', referredById: null });
    const repo = makeRepo({
      getSelf,
      trySaveCode: jest.fn<ReferralRepositoryPort['trySaveCode']>().mockResolvedValue(false),
    });
    const useCase = new GetReferralStatusUseCase({ repository: repo, codeGenerator: generator });

    const status = await useCase.execute('u1');

    expect(status.code).toBe('RACEWON1');
  });
});
