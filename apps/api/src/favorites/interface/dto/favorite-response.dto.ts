import { favoriteResponseSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

export class FavoriteResponseDto extends createZodDto(favoriteResponseSchema) {}
