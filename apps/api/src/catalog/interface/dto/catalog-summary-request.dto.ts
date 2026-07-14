import { catalogSummaryRequestSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class CatalogSummaryRequestDto extends createZodDto(catalogSummaryRequestSchema) {}
