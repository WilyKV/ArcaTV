import { trackedItemIdParamSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class TrackedItemIdParamDto extends createZodDto(trackedItemIdParamSchema) {}
