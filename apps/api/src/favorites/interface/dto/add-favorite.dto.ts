import { addFavoriteSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class AddFavoriteDto extends createZodDto(addFavoriteSchema) {}
