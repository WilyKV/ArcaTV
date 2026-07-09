import { importJobIdParamSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

export class ImportJobIdParamDto extends createZodDto(importJobIdParamSchema) {}
