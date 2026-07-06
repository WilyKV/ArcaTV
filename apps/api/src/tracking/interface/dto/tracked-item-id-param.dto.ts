import { trackedItemIdParamSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

export class TrackedItemIdParamDto extends createZodDto(trackedItemIdParamSchema) {}
