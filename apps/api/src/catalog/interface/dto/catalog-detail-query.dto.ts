import { catalogDetailQuerySchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class CatalogDetailQueryDto extends createZodDto(catalogDetailQuerySchema) {}
