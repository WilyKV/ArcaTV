-- Cloud-launch waiting list: public e-mail capture from the welcome page.
-- Mirrors existing conventions: client-generated UUID PK (no DB default),
-- snake_case columns, TIMESTAMPTZ(3). Unique email → re-submitting is a
-- P2002-idempotent no-op (ADR-0010).

-- CreateTable
CREATE TABLE "waitlist_signups" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "locale" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "waitlist_signups_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "waitlist_signups_email_key" ON "waitlist_signups"("email");
