import { upsertRatingSchema, type UpsertRating } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

/**
 * `upsertRatingSchema` is a `targetType`-discriminated UNION (four
 * mutually-exclusive branches — show/season/episode/movie), so its z.infer
 * output is a union of object shapes, not a single object type. TypeScript
 * rejects `class X extends createZodDto(schema) {}` for a union output
 * ("Base constructor return type ... is not an object type or intersection
 * of object types with statically known members") — a class's instance
 * shape must be statically describable, which a union of differently-shaped
 * variants isn't. `createZodDto` still returns a real, named runtime class
 * (see nestjs-zod's `dto.js`) carrying the static `schema`/`isZodDto`
 * members the global `ZodValidationPipe` reflects on — so exporting it
 * directly as a `const` (rather than subclassing it) keeps that runtime
 * behavior identical; the companion `type UpsertRatingDto = UpsertRating`
 * (declaration merging: a `const` and a `type` of the same name don't
 * collide) is what lets `@Body() body: UpsertRatingDto` still type as the
 * full discriminated union everywhere else in this module.
 */
export const UpsertRatingDto = createZodDto(upsertRatingSchema);
export type UpsertRatingDto = UpsertRating;
