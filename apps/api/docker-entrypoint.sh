#!/bin/sh
set -e

# Migrations are applied automatically on container start (dev/staging convenience).
# For production, prefer running `prisma migrate deploy` as an explicit, reversible
# release step (see docs/adr/0004-deploiement-clever-cloud.md) rather than on boot.
node_modules/.bin/prisma migrate deploy --schema=prisma/schema.prisma

exec node dist/main.js
