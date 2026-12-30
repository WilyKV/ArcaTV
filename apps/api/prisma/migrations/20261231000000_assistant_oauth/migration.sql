CREATE TABLE "assistant_oauth_clients" (
    "id" UUID NOT NULL PRIMARY KEY,
    "redirect_uri" VARCHAR(240) NOT NULL UNIQUE,
    "name" VARCHAR(60) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "assistant_oauth_requests" (
    "digest" CHAR(64) NOT NULL PRIMARY KEY,
    "browser_digest" CHAR(64) NOT NULL,
    "client_id" UUID NOT NULL REFERENCES "assistant_oauth_clients"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "redirect_uri" VARCHAR(240) NOT NULL,
    "audience" VARCHAR(300) NOT NULL,
    "state" VARCHAR(512),
    "challenge" CHAR(43) NOT NULL,
    "can_write" BOOLEAN NOT NULL,
    "granted_access" VARCHAR(5) CHECK ("granted_access" IN ('read', 'write')),
    "user_id" UUID REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "session_version" INTEGER,
    "code_digest" CHAR(64) UNIQUE,
    "expires_at" TIMESTAMPTZ(3) NOT NULL
);
CREATE INDEX "assistant_oauth_requests_expires_at_idx" ON "assistant_oauth_requests"("expires_at");
CREATE INDEX "assistant_oauth_requests_user_id_idx" ON "assistant_oauth_requests"("user_id");

CREATE TABLE "assistant_oauth_grants" (
    "id" UUID NOT NULL PRIMARY KEY,
    "client_id" UUID NOT NULL REFERENCES "assistant_oauth_clients"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "access" VARCHAR(5) NOT NULL CHECK ("access" IN ('read', 'write')),
    "audience" VARCHAR(300) NOT NULL,
    "session_version" INTEGER NOT NULL,
    "access_digest" CHAR(64) NOT NULL UNIQUE,
    "access_expires_at" TIMESTAMPTZ(3) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "assistant_oauth_grants_user_id_idx" ON "assistant_oauth_grants"("user_id");
CREATE INDEX "assistant_oauth_grants_expires_at_idx" ON "assistant_oauth_grants"("expires_at");

CREATE TABLE "assistant_oauth_refresh" (
    "digest" CHAR(64) NOT NULL PRIMARY KEY,
    "grant_id" UUID NOT NULL REFERENCES "assistant_oauth_grants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3)
);
CREATE INDEX "assistant_oauth_refresh_grant_id_idx" ON "assistant_oauth_refresh"("grant_id");
CREATE INDEX "assistant_oauth_refresh_expires_at_idx" ON "assistant_oauth_refresh"("expires_at");
