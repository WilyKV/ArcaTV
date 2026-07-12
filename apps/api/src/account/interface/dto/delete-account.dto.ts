import { deleteAccountRequestSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class DeleteAccountRequestDto extends createZodDto(deleteAccountRequestSchema) {}
