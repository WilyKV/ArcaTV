import { favoriteIdParamSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class FavoriteIdParamDto extends createZodDto(favoriteIdParamSchema) {}
