-- AlterTable: brute-force lockout bookkeeping (InitialPrompt.md §10).
-- Additive-only migration on top of the initial schema — no existing
-- columns are touched, so it is safe to deploy without downtime.
ALTER TABLE "users"
  ADD COLUMN "failed_login_count" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "locked_until" TIMESTAMPTZ(3);
