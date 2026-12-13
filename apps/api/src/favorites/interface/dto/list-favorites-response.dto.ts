import { listFavoritesResponseSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class ListFavoritesResponseDto extends createZodDto(listFavoritesResponseSchema) {}
