-- Per-language synopsis overlay for shows/movies. The base catalog cache holds
-- TMDB's default (en) overview; this side cache holds localized descriptions
-- for other UI languages. Keyed uniquely by (media_type, tmdb_id, language).

-- CreateTable
CREATE TABLE "media_overviews" (
    "id" UUID NOT NULL,
    "media_type" TEXT NOT NULL,
    "tmdb_id" INTEGER NOT NULL,
    "language" TEXT NOT NULL,
    "overview" TEXT,
    "synced_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "media_overviews_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "media_overviews_media_type_tmdb_id_language_key" ON "media_overviews"("media_type", "tmdb_id", "language");
