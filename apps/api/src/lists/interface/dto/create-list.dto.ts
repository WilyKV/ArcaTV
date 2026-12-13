import { createListSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class CreateListDto extends createZodDto(createListSchema) {}
