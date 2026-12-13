import { markEpisodeWatchedBodySchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class MarkEpisodeWatchedBodyDto extends createZodDto(markEpisodeWatchedBodySchema) {}
