import { addListItemSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

export class AddListItemDto extends createZodDto(addListItemSchema) {}
