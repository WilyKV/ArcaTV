import { profileResponseSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

/** Response-side DTO for GET/PATCH /profile/me (OpenAPI schema source). */
export class ProfileResponseDto extends createZodDto(profileResponseSchema) {}
