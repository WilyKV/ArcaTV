import { importJobRecordParamSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class ImportJobRecordParamDto extends createZodDto(importJobRecordParamSchema) {}
