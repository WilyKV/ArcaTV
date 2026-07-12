import { searchCatalogQuerySchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class SearchCatalogQueryDto extends createZodDto(searchCatalogQuerySchema) {}
