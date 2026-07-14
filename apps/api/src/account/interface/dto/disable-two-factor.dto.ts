import { disableTwoFactorRequestSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class DisableTwoFactorRequestDto extends createZodDto(disableTwoFactorRequestSchema) {}
