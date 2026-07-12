import { markUpToEpisodeParamSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class MarkUpToEpisodeParamDto extends createZodDto(markUpToEpisodeParamSchema) {}
