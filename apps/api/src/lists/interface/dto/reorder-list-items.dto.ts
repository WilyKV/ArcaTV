import { reorderListItemsSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class ReorderListItemsDto extends createZodDto(reorderListItemsSchema) {}
