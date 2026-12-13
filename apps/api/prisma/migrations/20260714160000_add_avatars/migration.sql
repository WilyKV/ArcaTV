-- Admin-managed avatar catalog: character images (data-URI) the admin uploads.

-- CreateTable
CREATE TABLE "avatars" (
    "id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "image" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "avatars_pkey" PRIMARY KEY ("id")
);
