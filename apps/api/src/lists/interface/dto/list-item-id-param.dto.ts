import { listItemIdParamSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class ListItemIdParamDto extends createZodDto(listItemIdParamSchema) {}
