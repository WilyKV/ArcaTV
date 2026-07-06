import { favoriteIdParamSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

export class FavoriteIdParamDto extends createZodDto(favoriteIdParamSchema) {}
