ALTER TABLE "list_items"
  ADD COLUMN "season_id" UUID,
  DROP CONSTRAINT "list_items_exactly_one_target",
  ADD CONSTRAINT "list_items_exactly_one_target" CHECK (num_nonnulls("show_id", "movie_id", "season_id") = 1),
  ADD CONSTRAINT "list_items_season_id_fkey" FOREIGN KEY ("season_id") REFERENCES "seasons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE UNIQUE INDEX "list_items_list_id_season_id_key" ON "list_items"("list_id", "season_id");
CREATE INDEX "list_items_season_id_idx" ON "list_items"("season_id");
