import type { JoinWaitlistRequest } from '@arcatv/shared';

/**
 * Records an interested visitor's e-mail for the cloud launch. Structural port
 * (a plain `{ save }`) so a test double satisfies it without NestJS DI.
 */
export interface WaitlistRepositoryPort {
  save(email: string, locale: string | null): Promise<void>;
}

export interface JoinWaitlistUseCaseDeps {
  repository: WaitlistRepositoryPort;
}

export class JoinWaitlistUseCase {
  constructor(private readonly deps: JoinWaitlistUseCaseDeps) {}

  async execute(input: JoinWaitlistRequest): Promise<void> {
    await this.deps.repository.save(input.email, input.locale ?? null);
  }
}
