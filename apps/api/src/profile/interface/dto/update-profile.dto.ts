import { updateProfileSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

/** Request-side DTO for PATCH /profile/me. */
export class UpdateProfileDto extends createZodDto(updateProfileSchema) {}
