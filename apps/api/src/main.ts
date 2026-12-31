import 'reflect-metadata';

import { VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Logger } from 'nestjs-pino';
import { cleanupOpenApiDoc, ZodValidationPipe } from 'nestjs-zod';

import { AppModule } from './app.module.js';
import { mountAssistantOAuth } from './assistant/oauth-http.js';
import { configureSecurityHeaders } from './common/security/security-headers.js';
import { ProblemDetailsFilter } from './common/filters/problem-details.filter.js';
import { flattenUnionQueryParameters } from './common/openapi/flatten-union-query-parameters.js';
import { mountMarathonShareBodyParser } from './lists/sharing/marathon-share-http.js';

async function bootstrap(): Promise<void> {
  const production = process.env['NODE_ENV'] === 'production';
  const allowedOrigins = (process.env['CORS_ORIGIN'] ?? 'http://localhost:5181')
    .split(',')
    .map((origin) => origin.trim());
  if (production && (
    !process.env['DATABASE_URL'] ||
    !process.env['JWT_ACCESS_SECRET'] ||
    !process.env['CORS_ORIGIN'] ||
    allowedOrigins.some((origin) => !/^https:\/\/[^/\s*]+$/u.test(origin))
  )) {
    throw new Error('Production requires a database, a JWT secret, and explicit HTTPS CORS origins');
  }
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true });

  if (app.get(ConfigService).get<string>('ARCATV_BEHIND_PROXY') === 'true') {
    app.set('trust proxy', 1);
  }

  app.useLogger(app.get(Logger));

  configureSecurityHeaders(app);

  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  });

  mountAssistantOAuth(app);
  mountMarathonShareBodyParser(app);

  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });

  app.useGlobalPipes(new ZodValidationPipe());
  app.useGlobalFilters(new ProblemDetailsFilter());

  // review m6 (OpenAPI, InitialPrompt.md §9): lets @nestjs/swagger read the
  // Zod schema behind every `createZodDto(...)` class (request AND, as of
  // this review pass, response DTOs — e.g. catalog/interface/dto/
  // show-aggregate.dto.ts) and render its actual fields, instead of an empty
  // `{}` object for every such class referenced by `type:` in an
  // `@ApiOkResponse`/`@ApiResponse`. Purely additive — only changes what
  // `GET /api/docs` serves, no request/response behavior on any real route.
  // nestjs-zod v5: `patchNestJsSwagger()` was replaced by post-processing the
  // generated document with `cleanupOpenApiDoc()` before `SwaggerModule.setup`.
  //
  // `flattenUnionQueryParameters` runs FIRST: `cleanupOpenApiDoc` throws on
  // any query/path parameter backed by a non-object Zod schema (e.g.
  // `GET /api/v1/ratings/by-target`'s `targetType`-discriminated union query
  // DTO) — see that module's doc comment for the full explanation. Purely a
  // documentation-shape fix, applied before the existing cleanup step.
  if (!production) {
    const openApiConfig = new DocumentBuilder()
    .setTitle('ArcaTV API')
    .setDescription(
      'API REST versionnée (/api/v1) de ArcaTV. Erreurs normalisées au format RFC 7807 (application/problem+json).',
    )
    .setVersion('1.0')
    .build();
    const openApiDocument = flattenUnionQueryParameters(SwaggerModule.createDocument(app, openApiConfig));
    SwaggerModule.setup('api/docs', app, cleanupOpenApiDoc(openApiDocument));
  }

  const port = Number(process.env['API_PORT_INTERNAL'] ?? 3000);
  await app.listen(port);
}

void bootstrap();
