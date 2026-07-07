import { ratingByTargetQuerySchema, type RatingByTargetQuery } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

/**
 * `ratingByTargetQuerySchema` is a `targetType`-discriminated union — see
 * upsert-rating.dto.ts's doc comment for why that means exporting the
 * `createZodDto` result directly (rather than `class X extends
 * createZodDto(schema) {}`) plus a same-named type alias, instead of
 * subclassing it.
 */
export const RatingByTargetQueryDto = createZodDto(ratingByTargetQuerySchema);
export type RatingByTargetQueryDto = RatingByTargetQuery;
