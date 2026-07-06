import { markSeasonWatchedParamSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

export class MarkSeasonWatchedParamDto extends createZodDto(markSeasonWatchedParamSchema) {}
