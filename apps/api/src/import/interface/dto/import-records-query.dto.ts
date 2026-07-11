import { importRecordsQuerySchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

export class ImportRecordsQueryDto extends createZodDto(importRecordsQuerySchema) {}
