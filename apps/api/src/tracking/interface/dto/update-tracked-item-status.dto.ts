import { updateTrackedItemStatusSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class UpdateTrackedItemStatusDto extends createZodDto(updateTrackedItemStatusSchema) {}
