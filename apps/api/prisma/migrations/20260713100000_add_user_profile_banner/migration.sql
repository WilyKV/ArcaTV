-- Profile banner: a reference (TMDB id + media type) to a show/movie the
-- user picked as their profile banner. Both columns nullable — a brand-new
-- account has no banner until one is chosen. No image is stored server-side;
-- the frontend resolves the picture from the referenced media.
ALTER TABLE "users" ADD COLUMN "banner_tmdb_id" INTEGER;
ALTER TABLE "users" ADD COLUMN "banner_media_type" TEXT;

-- Guard: banner_media_type, when set, is one of the two wire media types.
-- Both-null (no banner) stays valid. Mirrors the hand-written CHECK
-- constraints in 20260705193119_init/migration.sql (Prisma has no
-- declarative CHECK support as of this Prisma version).
ALTER TABLE "users" ADD CONSTRAINT "users_banner_media_type_check"
  CHECK ("banner_media_type" IS NULL OR "banner_media_type" IN ('show', 'movie'));
