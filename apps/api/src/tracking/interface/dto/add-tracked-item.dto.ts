import { addTrackedItemSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

export class AddTrackedItemDto extends createZodDto(addTrackedItemSchema) {}
