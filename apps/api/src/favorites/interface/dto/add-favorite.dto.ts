import { addFavoriteSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

export class AddFavoriteDto extends createZodDto(addFavoriteSchema) {}
