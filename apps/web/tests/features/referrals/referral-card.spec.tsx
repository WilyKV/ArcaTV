import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ReferralStatusResponse } from '@arcatv/shared';

import i18n from '../../../src/i18n/index.js';

interface QueryLike<T> {
  readonly data: T | undefined;
  readonly isPending: boolean;
  readonly isError: boolean;
}
interface MutationLike {
  readonly mutate: (code: string, opts?: { onSuccess?: () => void }) => void;
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly isSuccess: boolean;
  readonly error: Error | null;
}

const useReferralStatusMock = vi.hoisted(() => vi.fn<() => QueryLike<ReferralStatusResponse>>());
const useRedeemReferralMock = vi.hoisted(() => vi.fn<() => MutationLike>());

vi.mock('../../../src/features/referrals/hooks/use-referral.js', () => ({
  useReferralStatus: useReferralStatusMock,
  useRedeemReferral: useRedeemReferralMock,
}));

import { ReferralCard } from '../../../src/features/referrals/ReferralCard.js';

function idleMutation(mutate = vi.fn()): MutationLike {
  return { mutate, isPending: false, isError: false, isSuccess: false, error: null };
}

const status: ReferralStatusResponse = { code: 'ABC12345', referredCount: 2, hasReferrer: false };

describe('ReferralCard', () => {
  afterEach(() => vi.clearAllMocks());

  it('is collapsed by default (code hidden until expanded)', () => {
    useReferralStatusMock.mockReturnValue({ data: status, isPending: false, isError: false });
    useRedeemReferralMock.mockReturnValue(idleMutation());

    render(<ReferralCard />);
    expect(screen.getByRole('button', { name: new RegExp(i18n.t('referral.title')) })).toBeInTheDocument();
    expect(screen.queryByText('ABC12345')).not.toBeInTheDocument();
  });

  it('reveals the code, reward and referred count when expanded', async () => {
    useReferralStatusMock.mockReturnValue({ data: status, isPending: false, isError: false });
    useRedeemReferralMock.mockReturnValue(idleMutation());
    const user = userEvent.setup();

    render(<ReferralCard />);
    await user.click(screen.getByRole('button', { name: new RegExp(i18n.t('referral.title')) }));

    expect(screen.getByText('ABC12345')).toBeInTheDocument();
    expect(screen.getByText(i18n.t('referral.reward'), { exact: false })).toBeInTheDocument();
    expect(screen.getByText(i18n.t('referral.referredCount', { count: 2 }))).toBeInTheDocument();
  });

  it('redeems a code the user typed', async () => {
    const mutate = vi.fn();
    useReferralStatusMock.mockReturnValue({ data: status, isPending: false, isError: false });
    useRedeemReferralMock.mockReturnValue(idleMutation(mutate));
    const user = userEvent.setup();

    render(<ReferralCard />);
    await user.click(screen.getByRole('button', { name: new RegExp(i18n.t('referral.title')) }));
    await user.type(screen.getByLabelText(i18n.t('referral.redeemLabel')), 'friend01');
    await user.click(screen.getByRole('button', { name: i18n.t('referral.redeem') }));

    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate.mock.calls[0]?.[0]).toBe('friend01');
  });

  it('hides the redeem form once the user already has a referrer', async () => {
    useReferralStatusMock.mockReturnValue({ data: { ...status, hasReferrer: true }, isPending: false, isError: false });
    useRedeemReferralMock.mockReturnValue(idleMutation());
    const user = userEvent.setup();

    render(<ReferralCard />);
    await user.click(screen.getByRole('button', { name: new RegExp(i18n.t('referral.title')) }));
    expect(screen.queryByLabelText(i18n.t('referral.redeemLabel'))).not.toBeInTheDocument();
  });
});
