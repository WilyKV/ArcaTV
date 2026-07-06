import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { LoggerModule } from 'nestjs-pino';

import { AccountModule } from './account/interface/account.module.js';
import { CatalogModule } from './catalog/interface/catalog.module.js';
import { validateEnv } from './common/config/env.schema.js';
import { HealthModule } from './health/health.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv,
    }),
    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env['NODE_ENV'] === 'production' ? 'info' : 'debug',
        // Structured JSON logs in every environment; pretty-printing (if desired
        // locally) is opt-in via `| pino-pretty` rather than baked into the app.
        redact: ['req.headers.authorization', 'req.headers.cookie'],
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
    CatalogModule,
  ],
})
export class AppModule {}
