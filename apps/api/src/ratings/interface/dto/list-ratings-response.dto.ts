import { listRatingsResponseSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class ListRatingsResponseDto extends createZodDto(listRatingsResponseSchema) {}
