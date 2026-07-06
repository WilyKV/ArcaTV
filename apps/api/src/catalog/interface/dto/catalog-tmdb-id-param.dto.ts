import { catalogTmdbIdParamSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

export class CatalogTmdbIdParamDto extends createZodDto(catalogTmdbIdParamSchema) {}
