import { z } from 'zod';

/**
 * Contracts for the `account` (auth) module: register/login/refresh request
 * and response bodies (InitialPrompt.md §6 "Auth", §9 "Conception de
 * l'API"). Kept in packages/shared so apps/web validates forms against the
 * exact same rules the API enforces — one source of truth.
 *
 * Password policy note: InitialPrompt.md does not pin down an exact
 * length/complexity policy, only "argon2id" hashing and ASVS L2 posture
 * (§10). The policy below (12-128 chars, all four character classes) is a
 * documented default consistent with ASVS L2 password requirements — treat
 * it as a decision the product owner can tighten/loosen, not an immutable
 * spec.
 */
export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 128;

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(254)
  .email('Must be a valid email address.');

export const passwordSchema = z
  .string()
  .min(MIN_PASSWORD_LENGTH, `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`)
  .max(MAX_PASSWORD_LENGTH, `Password must be at most ${MAX_PASSWORD_LENGTH} characters long.`)
  .regex(/[a-z]/, 'Password must contain at least one lowercase letter.')
  .regex(/[A-Z]/, 'Password must contain at least one uppercase letter.')
  .regex(/[0-9]/, 'Password must contain at least one digit.')
  .regex(/[^a-zA-Z0-9]/, 'Password must contain at least one special character.');

export const displayNameSchema = z
  .string()
  .trim()
  .min(2, 'Display name must be at least 2 characters long.')
  .max(50, 'Display name must be at most 50 characters long.');

export const invitationTokenSchema = z.string().regex(/^\d{10}\.[A-Za-z0-9_-]{43}$/u);
export const issueInvitationRequestSchema = z.object({ email: emailSchema }).strict();
export const issueInvitationResponseSchema = z
  .object({ token: invitationTokenSchema, expiresAt: z.string().datetime() })
  .strict();
export type IssueInvitationResponse = z.infer<typeof issueInvitationResponseSchema>;

export const registerRequestSchema = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    displayName: displayNameSchema,
    invitation: invitationTokenSchema.optional(),
  })
  .strict();

export type RegisterRequest = z.infer<typeof registerRequestSchema>;

/**
 * What the API returns for a newly created account. Deliberately `.strict()`
 * so this schema doubles as a regression guard: if a future change ever
 * spreads the raw Prisma `User` row into the response, an accidental
 * `passwordHash` (or `password`) field fails validation instead of leaking
 * silently (InitialPrompt.md §10).
 */
export const registerResponseSchema = z
  .object({
    id: z.string().uuid(),
    email: emailSchema,
    displayName: displayNameSchema,
    createdAt: z.string().datetime(),
  })
  .strict();

export type RegisterResponse = z.infer<typeof registerResponseSchema>;

export const loginRequestSchema = z
  .object({
    email: emailSchema,
    // Deliberately *not* reusing passwordSchema: login must accept whatever
    // password an existing account was created with — the strength policy
    // only gates *new* passwords at registration time. Tightening the
    // policy later must never lock out existing users at login.
    password: z.string().min(1, 'Password is required.'),
    /**
     * Optional TOTP code, required only on a second submission when the account
     * has 2FA enabled (the first attempt fails with TWO_FACTOR_REQUIRED so the
     * client knows to prompt for it). 6 digits.
     */
    totp: z.string().regex(/^\d{6}$/u).optional(),
  })
  .strict();

/** Response of POST /api/v1/auth/2fa/enroll — the pending secret + a scannable otpauth URI. */
export const enrollTwoFactorRequestSchema = z.object({
  password: z.string().min(1),
  totp: z.string().regex(/^\d{6}$/u).optional(),
}).strict();

export type EnrollTwoFactorRequest = z.infer<typeof enrollTwoFactorRequestSchema>;

export const twoFactorEnrollResponseSchema = z
  .object({ secret: z.string().min(1), otpauthUri: z.string().min(1) })
  .strict();

export type TwoFactorEnrollResponse = z.infer<typeof twoFactorEnrollResponseSchema>;

/** POST /api/v1/auth/2fa/confirm — activate 2FA by proving a first valid code. */
export const confirmTwoFactorRequestSchema = z.object({ code: z.string().regex(/^\d{6}$/u) }).strict();

export type ConfirmTwoFactorRequest = z.infer<typeof confirmTwoFactorRequestSchema>;

/** POST /api/v1/auth/2fa/disable — requires both active factors. */
export const disableTwoFactorRequestSchema = enrollTwoFactorRequestSchema.required({ totp: true });

export type DisableTwoFactorRequest = z.infer<typeof disableTwoFactorRequestSchema>;

export type LoginRequest = z.infer<typeof loginRequestSchema>;

/**
 * Shared response shape for both POST /auth/login and POST /auth/refresh.
 * The refresh token itself never appears here — it only ever travels as an
 * httpOnly/Secure/SameSite cookie (InitialPrompt.md §6/§10). `.strict()`
 * turns that omission into a regression-tested contract instead of a mere
 * convention: a server accidentally adding `refreshToken` to the body would
 * fail this schema.
 */
export const accessTokenResponseSchema = z
  .object({
    accessToken: z.string().min(1),
    tokenType: z.literal('Bearer'),
    expiresIn: z.number().int().positive(),
  })
  .strict();

export type AccessTokenResponse = z.infer<typeof accessTokenResponseSchema>;

/**
 * Response contract for GET /api/v1/auth/me (Module C, tranche T0). Same
 * public shape as `registerResponseSchema` — both endpoints hand back
 * exactly the account's public representation (`PublicUser`), never
 * anything sensitive (passwordHash, failedAttempts, lockedUntil, ...).
 * Deliberately `.strict()` for the same regression-guard reason as
 * `registerResponseSchema`.
 */
/**
 * Request contract for PATCH /api/v1/auth/password. `currentPassword` only
 * needs to be present (an existing, possibly pre-policy password must be
 * accepted for re-confirmation, exactly like loginRequestSchema); the real
 * check is against the stored hash. `newPassword` must satisfy the full
 * strong-password policy. `.strict()` for the usual regression-guard reason.
 */
export const changePasswordRequestSchema = z
  .object({
    currentPassword: z.string().min(1),
    newPassword: passwordSchema,
  })
  .strict();

export type ChangePasswordRequest = z.infer<typeof changePasswordRequestSchema>;

export const meResponseSchema = z
  .object({
    id: z.string().uuid(),
    email: emailSchema,
    displayName: displayNameSchema,
    createdAt: z.string().datetime(),
    /**
     * Whether this account may persist its data to the cloud (the shared
     * server DB) rather than local-first storage. Derived server-side —
     * true for admins (env allowlist) and, later, paying subscribers. Drives
     * the frontend's StorageService adapter selection (cloud vs local).
     */
    cloudEnabled: z.boolean(),
    /**
     * Whether this account is an administrator (persisted `isAdmin`, set from
     * the console). Gates the admin panel in the UI. Distinct from
     * `cloudEnabled`, which will also be true for future paying subscribers who
     * are NOT admins.
     */
    isAdmin: z.boolean(),
    /** Whether the account has confirmed TOTP two-factor auth (gates the 2FA UI state). */
    twoFactorEnabled: z.boolean(),
  })
  .strict();

export type MeResponse = z.infer<typeof meResponseSchema>;

/**
 * Request contract for DELETE /api/v1/auth/me (Module D / RGPD, tranche D1
 * — right to erasure). Only requires the *presence* of a non-empty
 * password, exactly like `loginRequestSchema`: the real verification
 * happens against the stored hash in `DeleteAccountUseCase`, not here — an
 * existing (possibly pre-policy, low-entropy) password must still be
 * accepted. `.strict()` for the same regression-guard reason as every other
 * request schema in this file: a stray extra field (e.g. a client-supplied
 * `confirm` flag or `userId`) must fail validation instead of being
 * silently ignored — the target user always comes from the access token
 * (ADR-0009), never the request body.
 */
export const deleteAccountRequestSchema = z
  .object({
    password: z.string().min(1, 'Password is required.'),
  })
  .strict();

export type DeleteAccountRequest = z.infer<typeof deleteAccountRequestSchema>;
