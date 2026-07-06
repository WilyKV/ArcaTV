import { listResponseSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

export class ListResponseDto extends createZodDto(listResponseSchema) {}
