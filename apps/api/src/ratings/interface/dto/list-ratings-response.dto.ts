import { listRatingsResponseSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

export class ListRatingsResponseDto extends createZodDto(listRatingsResponseSchema) {}
