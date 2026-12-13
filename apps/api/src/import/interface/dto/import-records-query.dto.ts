import { importRecordsQuerySchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class ImportRecordsQueryDto extends createZodDto(importRecordsQuerySchema) {}
