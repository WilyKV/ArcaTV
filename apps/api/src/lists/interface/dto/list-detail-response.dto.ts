import { listDetailResponseSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class ListDetailResponseDto extends createZodDto(listDetailResponseSchema) {}
