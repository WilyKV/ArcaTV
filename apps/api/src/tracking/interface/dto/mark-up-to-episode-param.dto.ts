import { markUpToEpisodeParamSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

export class MarkUpToEpisodeParamDto extends createZodDto(markUpToEpisodeParamSchema) {}
