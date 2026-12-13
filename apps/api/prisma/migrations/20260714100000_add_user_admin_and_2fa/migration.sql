-- Admin flag: grants the admin panel + cloud (DB) storage regardless of the
-- AUTH_ADMIN_EMAILS allowlist. Promoted from the console (scripts/set-admin.ts),
-- never via an API route.
ALTER TABLE "users" ADD COLUMN "is_admin" BOOLEAN NOT NULL DEFAULT false;

-- Optional TOTP two-factor authentication. `two_factor_secret` holds the base32
-- shared secret (nullable = never enrolled); `two_factor_enabled` flips true
-- only once the user confirms a first valid code.
ALTER TABLE "users" ADD COLUMN "two_factor_secret" TEXT;
ALTER TABLE "users" ADD COLUMN "two_factor_enabled" BOOLEAN NOT NULL DEFAULT false;
