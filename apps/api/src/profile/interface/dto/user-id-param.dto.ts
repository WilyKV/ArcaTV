import { userIdParamSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

/** Path-param DTO for POST/DELETE /profile/follows/:userId. */
export class UserIdParamDto extends createZodDto(userIdParamSchema) {}
