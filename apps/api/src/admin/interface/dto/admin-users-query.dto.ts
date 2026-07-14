import { adminUsersQuerySchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class AdminUsersQueryDto extends createZodDto(adminUsersQuerySchema) {}
