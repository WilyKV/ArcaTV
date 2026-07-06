import { listItemIdParamSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

export class ListItemIdParamDto extends createZodDto(listItemIdParamSchema) {}
