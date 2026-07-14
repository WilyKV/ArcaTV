import { adminUserIdParamSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class AdminUserIdParamDto extends createZodDto(adminUserIdParamSchema) {}
