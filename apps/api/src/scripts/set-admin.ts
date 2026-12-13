/**
 * Console command to grant or revoke admin rights on an account, so an
 * operator never has to touch the database by hand.
 *
 * In local dev (pnpm + tsx available):
 *   pnpm --filter @arcatv/api admin:set <email>          # promote to admin
 *   pnpm --filter @arcatv/api admin:set <email> --off    # revoke admin
 *   pnpm --filter @arcatv/api admin:set --list           # list current admins
 *
 * In a production container (only `node` + the compiled dist/ + prod deps —
 * no pnpm, no tsx). WORKDIR is /repo/apps/api:
 *   node dist/scripts/set-admin.js <email>
 *   node dist/scripts/set-admin.js <email> --off
 *   node dist/scripts/set-admin.js --list
 * e.g.  docker compose exec api node dist/scripts/set-admin.js you@example.com
 *
 * Admin implies cloud (DB) storage + access to the admin panel. Requires
 * DATABASE_URL in the environment (already set in the deployed environment).
 */
import { PrismaClient } from '@prisma/client';

const USAGE = 'Usage: pnpm --filter @arcatv/api admin:set <email> [--off] | --list';

async function listAdmins(prisma: PrismaClient): Promise<void> {
  const admins = await prisma.user.findMany({
    where: { isAdmin: true, deletedAt: null },
    select: { email: true, displayName: true },
    orderBy: { email: 'asc' },
  });
  if (admins.length === 0) {
    console.log('No admins yet.');
    return;
  }
  console.log(`Admins (${admins.length}):`);
  for (const admin of admins) console.log(`  - ${admin.email} (${admin.displayName})`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const prisma = new PrismaClient();
  try {
    if (args.includes('--list')) {
      await listAdmins(prisma);
      return;
    }

    const disable = args.includes('--off') || args.includes('--disable');
    const email = args.find((arg) => !arg.startsWith('--'))?.trim().toLowerCase();
    if (email === undefined || email.length === 0) {
      console.error(USAGE);
      process.exitCode = 1;
      return;
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (user === null || user.deletedAt !== null) {
      console.error(`No active account found for "${email}".`);
      process.exitCode = 1;
      return;
    }

    const updated = await prisma.user.update({ where: { id: user.id }, data: { isAdmin: !disable } });
    console.log(`✅ ${updated.email} is now ${updated.isAdmin ? 'an ADMIN' : 'a regular user'}.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
