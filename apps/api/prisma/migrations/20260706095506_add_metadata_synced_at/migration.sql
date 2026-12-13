-- AlterTable
ALTER TABLE "episodes" ADD COLUMN     "metadata_synced_at" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "movies" ADD COLUMN     "metadata_synced_at" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "seasons" ADD COLUMN     "metadata_synced_at" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "shows" ADD COLUMN     "metadata_synced_at" TIMESTAMPTZ(3);
