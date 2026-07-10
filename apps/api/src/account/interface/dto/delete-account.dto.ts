import { deleteAccountRequestSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

export class DeleteAccountRequestDto extends createZodDto(deleteAccountRequestSchema) {}
