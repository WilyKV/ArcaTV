import { z } from 'zod';

/**
 * Cloud-launch waiting list. The welcome page lets an interested visitor leave
 * their e-mail to be notified when the cloud offering ships. Public + un
 * authenticated (they may not have an account yet); idempotent per e-mail.
 */
export const joinWaitlistRequestSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(320),
    locale: z.string().min(2).max(10).optional(),
  })
  .strict();

export type JoinWaitlistRequest = z.infer<typeof joinWaitlistRequestSchema>;

/** Deliberately opaque: never reveal whether the e-mail was already on the list. */
export const joinWaitlistResponseSchema = z.object({ ok: z.literal(true) }).strict();

export type JoinWaitlistResponse = z.infer<typeof joinWaitlistResponseSchema>;
