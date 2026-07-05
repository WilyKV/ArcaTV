import { PrismaClient } from '@prisma/client';

/**
 * Minimal dev seed: a single dev user, so the API/web shells have something
 * to point at locally. Business seed data (shows/movies/etc.) will grow
 * alongside the features that need it — this is intentionally not a full
 * fixture set.
 */
const prisma = new PrismaClient();

async function main(): Promise<void> {
  const devUser = await prisma.user.upsert({
    where: { email: 'dev@bingelog.local' },
    update: {},
    create: {
      email: 'dev@bingelog.local',
      // Placeholder hash — auth (argon2id) is not implemented yet (see
      // InitialPrompt.md §6/§16); this seed only exists to have a stable
      // dev user id to reference while building out other modules.
      passwordHash: 'unset-until-auth-module-lands',
      displayName: 'Dev User',
    },
  });

  console.log(`Seeded dev user: ${devUser.email} (${devUser.id})`);
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
