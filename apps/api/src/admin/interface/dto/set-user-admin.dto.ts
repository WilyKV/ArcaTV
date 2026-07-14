import { setUserAdminSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class SetUserAdminDto extends createZodDto(setUserAdminSchema) {}
