import { searchCatalogQuerySchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

export class SearchCatalogQueryDto extends createZodDto(searchCatalogQuerySchema) {}
