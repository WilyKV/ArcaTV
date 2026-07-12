import { listIdParamSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class ListIdParamDto extends createZodDto(listIdParamSchema) {}
