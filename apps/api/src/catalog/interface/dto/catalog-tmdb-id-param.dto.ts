import { catalogTmdbIdParamSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class CatalogTmdbIdParamDto extends createZodDto(catalogTmdbIdParamSchema) {}
