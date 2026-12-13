import { enrollTwoFactorRequestSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class EnrollTwoFactorRequestDto extends createZodDto(enrollTwoFactorRequestSchema) {}
