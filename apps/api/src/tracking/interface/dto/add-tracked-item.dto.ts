import { addTrackedItemSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class AddTrackedItemDto extends createZodDto(addTrackedItemSchema) {}
