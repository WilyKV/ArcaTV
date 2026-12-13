-- T-c1: replace ImportRecord.resolved (Boolean) with a 4-state status enum.
-- Hand-written because Prisma's migrate-dev diffing cannot express
-- "convert data then drop a column" in a single generated migration.

-- 1. new enum type (mirrors ImportStatus's own @@map convention)
CREATE TYPE "import_record_status" AS ENUM ('PENDING', 'RESOLVED', 'UNRESOLVED', 'IGNORED');

-- 2. add the column, defaulting every row (existing AND future) to PENDING
ALTER TABLE "import_records" ADD COLUMN "status" "import_record_status" NOT NULL DEFAULT 'PENDING';

-- 3. data migration: existing resolved=true rows become RESOLVED — must run
--    before the column backing `resolved` is dropped
UPDATE "import_records" SET "status" = 'RESOLVED' WHERE "resolved" = true;

-- 4. drop the old boolean now that every row has been converted
ALTER TABLE "import_records" DROP COLUMN "resolved";

-- 5. composite index backing findByJobAndStatus's WHERE clause
CREATE INDEX "import_records_import_job_id_status_idx" ON "import_records"("import_job_id", "status");
