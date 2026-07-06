import { listDetailResponseSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

export class ListDetailResponseDto extends createZodDto(listDetailResponseSchema) {}
