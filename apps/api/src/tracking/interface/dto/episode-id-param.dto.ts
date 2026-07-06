import { episodeIdParamSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

export class EpisodeIdParamDto extends createZodDto(episodeIdParamSchema) {}
