ALTER TABLE "lists" ADD COLUMN "copied_from_share_id" UUID;
CREATE UNIQUE INDEX "lists_user_id_copied_from_share_id_key" ON "lists"("user_id", "copied_from_share_id");

CREATE TABLE "marathon_shares" (
  "id" UUID NOT NULL PRIMARY KEY,
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "source_id" UUID NOT NULL,
  "cloud_list_id" UUID REFERENCES "lists"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "snapshot" JSONB NOT NULL
);
CREATE UNIQUE INDEX "marathon_shares_user_id_source_id_key" ON "marathon_shares"("user_id", "source_id");
CREATE UNIQUE INDEX "marathon_shares_cloud_list_id_key" ON "marathon_shares"("cloud_list_id");
