import { joinWaitlistResponseSchema, type JoinWaitlistResponse } from '@arcatv/shared';

import { apiRequestParsed } from '../client.js';

/** Public cloud-launch waiting list — records an interested visitor's e-mail. */
export async function joinWaitlist(email: string, locale?: string): Promise<JoinWaitlistResponse> {
  return apiRequestParsed(joinWaitlistResponseSchema, '/waitlist', {
    method: 'POST',
    body: locale !== undefined ? { email, locale } : { email },
  });
}
