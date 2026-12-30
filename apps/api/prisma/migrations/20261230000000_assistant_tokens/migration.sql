CREATE TABLE "assistant_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "label" VARCHAR(60) NOT NULL,
    "access" VARCHAR(5) NOT NULL CHECK ("access" IN ('read', 'write')),
    "digest" CHAR(64) NOT NULL,
    "session_version" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "assistant_tokens_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "assistant_tokens_user_id_fkey" FOREIGN KEY ("user_id")
      REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "assistant_tokens_digest_key" ON "assistant_tokens"("digest");
CREATE INDEX "assistant_tokens_user_id_idx" ON "assistant_tokens"("user_id");
