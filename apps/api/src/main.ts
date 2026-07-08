import 'reflect-metadata';

import { VersioningType } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Logger } from 'nestjs-pino';
import { cleanupOpenApiDoc, ZodValidationPipe } from 'nestjs-zod';

import { AppModule } from './app.module.js';
import { configureSecurityHeaders } from './common/security/security-headers.js';
import { ProblemDetailsFilter } from './common/filters/problem-details.filter.js';
import { flattenUnionQueryParameters } from './common/openapi/flatten-union-query-parameters.js';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });

  app.useLogger(app.get(Logger));

  configureSecurityHeaders(app);

  app.enableCors({
    origin: (process.env['CORS_ORIGIN'] ?? 'http://localhost:5180').split(','),
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  });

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
  const openApiConfig = new DocumentBuilder()
    .setTitle('Bingelog API')
    .setDescription(
      'API REST versionnée (/api/v1) de Bingelog. Erreurs normalisées au format RFC 7807 (application/problem+json).',
    )
    .setVersion('1.0')
    .build();
  const openApiDocument = flattenUnionQueryParameters(SwaggerModule.createDocument(app, openApiConfig));
  SwaggerModule.setup('api/docs', app, cleanupOpenApiDoc(openApiDocument));

  const port = Number(process.env['API_PORT_INTERNAL'] ?? 3000);
  await app.listen(port);
}

void bootstrap();
