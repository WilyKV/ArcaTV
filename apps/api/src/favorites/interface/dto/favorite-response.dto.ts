import { favoriteResponseSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class FavoriteResponseDto extends createZodDto(favoriteResponseSchema) {}
