import { episodeIdParamSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class EpisodeIdParamDto extends createZodDto(episodeIdParamSchema) {}
