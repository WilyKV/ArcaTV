import { listFavoritesResponseSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

export class ListFavoritesResponseDto extends createZodDto(listFavoritesResponseSchema) {}
