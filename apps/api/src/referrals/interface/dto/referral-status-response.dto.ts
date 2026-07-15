import { referralStatusResponseSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

/** OpenAPI response DTO for `GET /referrals/me` — schema source only. */
export class ReferralStatusResponseDto extends createZodDto(referralStatusResponseSchema) {}
