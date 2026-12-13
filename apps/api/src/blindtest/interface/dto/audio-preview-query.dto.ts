import { audioPreviewQuerySchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class AudioPreviewQueryDto extends createZodDto(audioPreviewQuerySchema) {}
