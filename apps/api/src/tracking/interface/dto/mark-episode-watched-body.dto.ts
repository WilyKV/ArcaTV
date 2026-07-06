import { markEpisodeWatchedBodySchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

export class MarkEpisodeWatchedBodyDto extends createZodDto(markEpisodeWatchedBodySchema) {}
