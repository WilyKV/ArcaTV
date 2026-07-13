-- Directed follow edges backing the profile "abonnements"/"abonnés" stats.
-- Mirrors the init migration's conventions: client-generated UUID PK (no DB
-- default), snake_case columns, TIMESTAMPTZ(3), FKs ON DELETE CASCADE.

-- CreateTable
CREATE TABLE "follows" (
    "id" UUID NOT NULL,
    "follower_id" UUID NOT NULL,
    "following_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "follows_pkey" PRIMARY KEY ("id")
);

-- CreateIndex: a (follower, following) edge is unique — re-following is a
-- P2002-idempotent no-op (ADR-0010).
CREATE UNIQUE INDEX "follows_follower_id_following_id_key" ON "follows"("follower_id", "following_id");

-- CreateIndex: backs the followers-count query (WHERE following_id = ...).
CREATE INDEX "follows_following_id_idx" ON "follows"("following_id");

-- A user can never follow themselves (hand-written CHECK — Prisma has no
-- declarative CHECK support as of this Prisma version).
ALTER TABLE "follows" ADD CONSTRAINT "follows_no_self_follow"
  CHECK ("follower_id" <> "following_id");

-- AddForeignKey
ALTER TABLE "follows" ADD CONSTRAINT "follows_follower_id_fkey" FOREIGN KEY ("follower_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follows" ADD CONSTRAINT "follows_following_id_fkey" FOREIGN KEY ("following_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
