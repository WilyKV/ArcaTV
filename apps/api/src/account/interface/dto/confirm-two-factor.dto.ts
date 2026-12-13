import { confirmTwoFactorRequestSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class ConfirmTwoFactorRequestDto extends createZodDto(confirmTwoFactorRequestSchema) {}
