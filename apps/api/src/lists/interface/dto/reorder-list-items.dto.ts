import { reorderListItemsSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

export class ReorderListItemsDto extends createZodDto(reorderListItemsSchema) {}
