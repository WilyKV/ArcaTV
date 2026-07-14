import { joinWaitlistRequestSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class JoinWaitlistRequestDto extends createZodDto(joinWaitlistRequestSchema) {}
