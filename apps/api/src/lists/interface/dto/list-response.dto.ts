import { listResponseSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class ListResponseDto extends createZodDto(listResponseSchema) {}
