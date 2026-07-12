import { markSeasonWatchedParamSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class MarkSeasonWatchedParamDto extends createZodDto(markSeasonWatchedParamSchema) {}
