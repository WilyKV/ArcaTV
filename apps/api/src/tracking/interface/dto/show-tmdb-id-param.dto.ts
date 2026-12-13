import { showTmdbIdParamSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

/** Path-param DTO for GET /tracking/shows/:tmdbId/episodes. */
export class ShowTmdbIdParamDto extends createZodDto(showTmdbIdParamSchema) {}
