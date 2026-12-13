import { importJobIdParamSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class ImportJobIdParamDto extends createZodDto(importJobIdParamSchema) {}
