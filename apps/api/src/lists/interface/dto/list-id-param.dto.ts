import { listIdParamSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

export class ListIdParamDto extends createZodDto(listIdParamSchema) {}
