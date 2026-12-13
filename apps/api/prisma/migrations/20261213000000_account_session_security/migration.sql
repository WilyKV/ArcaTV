ALTER TABLE "users"
  ADD COLUMN "session_version" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "two_factor_pending_secret" TEXT,
  ADD COLUMN "two_factor_pending_until" TIMESTAMPTZ(3);

ALTER TABLE "refresh_tokens" ADD COLUMN "session_version" INTEGER NOT NULL DEFAULT 0;
