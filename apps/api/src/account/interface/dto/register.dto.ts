import { registerRequestSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

export class RegisterRequestDto extends createZodDto(registerRequestSchema) {}
