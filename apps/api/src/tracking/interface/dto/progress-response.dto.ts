import { movieProgressSchema, showProgressSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

/**
 * review m6 (OpenAPI): response-side DTOs for
 * `GET /tracking/items/:trackedItemId/progress`. `progressResponseSchema`
 * (the shared contract) is a `mediaType`-discriminated union, and
 * `createZodDto` needs an object schema (not a union) as its base — so each
 * branch gets its own DTO class here, combined back into a `oneOf` via
 * `@ApiExtraModels`/`getSchemaPath` on the route itself
 * (`tracking.controller.ts`), rather than documented as a single flattened
 * shape that would hide the discriminant.
 */
export class ShowProgressResponseDto extends createZodDto(showProgressSchema) {}
export class MovieProgressResponseDto extends createZodDto(movieProgressSchema) {}
