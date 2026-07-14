import { describe, expect, it, jest } from '@jest/globals';

import { JoinWaitlistUseCase } from './join-waitlist.use-case.js';

describe('JoinWaitlistUseCase', () => {
  it('saves the e-mail and locale', async () => {
    const save = jest.fn<(email: string, locale: string | null) => Promise<void>>(() => Promise.resolve());
    const useCase = new JoinWaitlistUseCase({ repository: { save } });

    await useCase.execute({ email: 'fan@example.com', locale: 'fr' });

    expect(save).toHaveBeenCalledWith('fan@example.com', 'fr');
  });

  it('normalizes a missing locale to null', async () => {
    const save = jest.fn<(email: string, locale: string | null) => Promise<void>>(() => Promise.resolve());
    const useCase = new JoinWaitlistUseCase({ repository: { save } });

    await useCase.execute({ email: 'fan@example.com' });

    expect(save).toHaveBeenCalledWith('fan@example.com', null);
  });
});
