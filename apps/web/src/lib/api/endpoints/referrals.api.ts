import { referralStatusResponseSchema, type ReferralStatusResponse } from '@arcatv/shared';

import { apiRequest, apiRequestParsed } from '../client.js';

/**
 * Referral ("parrainage") is inherently a CLOUD feature — it links accounts on
 * the shared server, so there is no local-first path. The UI only renders it
 * for `cloudEnabled` accounts.
 */
export async function getReferralStatus(): Promise<ReferralStatusResponse> {
  return apiRequestParsed(referralStatusResponseSchema, '/referrals/me', { auth: true });
}

export async function redeemReferral(code: string): Promise<void> {
  await apiRequest('/referrals/redeem', { auth: true, method: 'POST', body: { code } });
}
