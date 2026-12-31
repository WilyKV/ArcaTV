import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { LoggerModule } from 'nestjs-pino';

import { AccountModule } from './account/interface/account.module.js';
import { AssistantModule } from './assistant/assistant.module.js';
import { CatalogModule } from './catalog/interface/catalog.module.js';
import { CommentsModule } from './comments/interface/comments.module.js';
import { JwtAuthGuard } from './common/auth/jwt-auth.guard.js';
import { validateEnv } from './common/config/env.schema.js';
import { DefaultEmptyBodyMiddleware } from './common/http/default-empty-body.middleware.js';
import { PrismaModule } from './common/prisma/prisma.module.js';
import { FavoritesModule } from './favorites/interface/favorites.module.js';
import { HealthModule } from './health/health.module.js';
import { AdminModule } from './admin/interface/admin.module.js';
import { AvatarsModule } from './avatars/interface/avatars.module.js';
import { ImportModule } from './import/interface/import.module.js';
import { ListsModule } from './lists/interface/lists.module.js';
import { ProfileModule } from './profile/interface/profile.module.js';
import { RatingsModule } from './ratings/interface/ratings.module.js';
import { ReferralsModule } from './referrals/interface/referrals.module.js';
import { TrackingModule } from './tracking/interface/tracking.module.js';

@Module({
  imports: [
    PrismaModule,
    ConfigModule.forRoot({
      isGlobal: true,
      // The API always runs with `apps/api` as cwd (nest start, pnpm
      // --filter dev, turbo), but the git-ignored `.env` lives at the repo
      // root — see `make dev`, which only works today because it does
      // `source .env` before spawning anything. `envFilePath` lets
      // @nestjs/config find it directly so IDE/`nest start`/`pnpm dev`
      // launches also pick up API_PORT_INTERNAL/CORS_ORIGIN/etc. dotenv
      // (used internally) never overwrites a variable already present in
      // `process.env`, so real env sources (CI, docker-compose, and test
      // suites that set `process.env.DATABASE_URL` from a testcontainer
      // before AppModule is compiled) stay authoritative — no regression.
      envFilePath: ['.env', '../../.env'],
      validate: validateEnv,
    }),
    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env['NODE_ENV'] === 'production' ? 'info' : 'debug',
        // Structured JSON logs in every environment; pretty-printing (if desired
        // locally) is opt-in via `| pino-pretty` rather than baked into the app.
        redact: {
          paths: ['req.headers', 'req.query', 'res.headers'],
          remove: true,
        },
        serializers: {
          req: (request: { id?: string | number; method?: string; url?: string }) => ({
            id: request.id,
            method: request.method,
            url: request.url?.split('?', 1)[0]?.replace(/(\/marathon-shares\/)[^/]+/u, '$1[redacted]'),
          }),
          res: (response: { statusCode?: number }) => ({ statusCode: response.statusCode }),
        },
        customProps: () => ({ context: 'HTTP' }),
      },
    }),
    // NOTE: no `ThrottlerModule.forRoot()` here — `AccountModule` and
    // `CatalogModule` each import it themselves, both pointing at the exact
    // same shared `THROTTLER_CONFIG` constant (see
    // common/throttler/throttler.config.ts for why identical options across
    // both registrations is what keeps them from clobbering each other once
    // composed together here, while still letting each module be built and
    // tested standalone, e.g. apps/api/test/account.integration-spec.ts).
    HealthModule,
    AccountModule,
    AssistantModule,
    CatalogModule,
    TrackingModule,
    FavoritesModule,
    ListsModule,
    RatingsModule,
    CommentsModule,
    ReferralsModule,
    ImportModule,
    AdminModule,
    AvatarsModule,
    ProfileModule,
  ],
  providers: [
    // Plain JwtService instance (no JwtModule registration), mirroring
    // AccountModule's own provider — see JwtAuthGuard's doc comment for why
    // a missing JWT_ACCESS_SECRET must only fail actual requests, never
    // module bootstrap.
    { provide: JwtService, useFactory: (): JwtService => new JwtService() },
    // Global fail-closed guard (InitialPrompt.md auth guard task): every
    // route requires a valid Authorization: Bearer token unless marked
    // @Public(). See jwt-auth.guard.ts.
    { provide: APP_GUARD, useClass: JwtAuthGuard },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(DefaultEmptyBodyMiddleware).forRoutes('*');
  }
}
