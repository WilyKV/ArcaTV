import type { ReferralCodeGeneratorPort } from '../ports/referral-code-generator.port.js';
import type { ReferralRepositoryPort } from '../ports/referral-repository.port.js';

/**
 * Backs `GET /api/v1/referrals/me`. Generates the caller's code lazily on first
 * read (retrying on the rare unique collision) so codes only exist for users
 * who actually look at their referral panel.
 */
export interface ReferralStatus {
  code: string;
  referredCount: number;
  hasReferrer: boolean;
}

export interface GetReferralStatusUseCaseDeps {
  repository: ReferralRepositoryPort;
  codeGenerator: ReferralCodeGeneratorPort;
  maxAttempts?: number;
}

export class GetReferralStatusUseCase {
  constructor(private readonly deps: GetReferralStatusUseCaseDeps) {}

  async execute(userId: string): Promise<ReferralStatus> {
    const self = await this.deps.repository.getSelf(userId);
    if (self === null) {
      // Authenticated but no row — treat as an empty status rather than 500.
      throw new Error('Referral status requested for a missing user.');
    }

    let code = self.referralCode;
    if (code === null) {
      code = await this.generateAndSaveCode(userId);
    }

    const referredCount = await this.deps.repository.countReferred(userId);
    return { code, referredCount, hasReferrer: self.referredById !== null };
  }

  private async generateAndSaveCode(userId: string): Promise<string> {
    const attempts = this.deps.maxAttempts ?? 5;
    for (let i = 0; i < attempts; i += 1) {
      const candidate = this.deps.codeGenerator.generate();
      const saved = await this.deps.repository.trySaveCode(userId, candidate);
      if (saved) {
        return candidate;
      }
      // Either a code collision, or another request saved a code first — re-read.
      const refreshed = await this.deps.repository.getSelf(userId);
      if (refreshed?.referralCode != null) {
        return refreshed.referralCode;
      }
    }
    throw new Error('Could not allocate a unique referral code.');
  }
}
