-- Score range guard: `Rating.score` is a personal 1-10 score
-- (ratingScoreSchema in @bingelog/shared enforces this at the wire boundary
-- already); this CHECK constraint enforces the same invariant at the DB
-- layer so it holds regardless of entry point (application code, a future
-- migration/backfill script, manual psql access, etc.) — same rationale as
-- the "exactly one target" CHECK constraints added by hand in
-- 20260705193119_init/migration.sql (Prisma has no declarative CHECK
-- support as of this Prisma version).
ALTER TABLE "ratings" ADD CONSTRAINT "ratings_score_range"
  CHECK (score BETWEEN 1 AND 10);
