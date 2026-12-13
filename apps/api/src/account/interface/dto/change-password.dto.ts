import { changePasswordRequestSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class ChangePasswordRequestDto extends createZodDto(changePasswordRequestSchema) {}
