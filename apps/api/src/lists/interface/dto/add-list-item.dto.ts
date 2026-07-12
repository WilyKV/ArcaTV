import { addListItemSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class AddListItemDto extends createZodDto(addListItemSchema) {}
