import { problemDetailsSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

/** Documents the RFC 7807 shape this module's error responses send. */
export class ReferralsProblemDetailsDto extends createZodDto(problemDetailsSchema) {}
