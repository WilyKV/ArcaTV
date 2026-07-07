import { ratingResponseSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

/**
 * review m6 (OpenAPI): response-side DTO for `POST /ratings` and
 * `GET /ratings/:ratingId` / `GET /ratings/by-target`, used only as
 * `@ApiOkResponse`/`@ApiResponse({ type })`'s schema source in
 * `ratings.controller.ts` — never for validation.
 */
export class RatingResponseDto extends createZodDto(ratingResponseSchema) {}
