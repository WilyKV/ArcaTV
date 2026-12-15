ALTER TABLE "tracked_items" ADD COLUMN "ignored_seasons" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];
