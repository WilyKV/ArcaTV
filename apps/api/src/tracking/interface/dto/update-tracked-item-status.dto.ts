import { updateTrackedItemStatusSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

export class UpdateTrackedItemStatusDto extends createZodDto(updateTrackedItemStatusSchema) {}
