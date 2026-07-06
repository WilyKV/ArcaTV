import { createListSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

export class CreateListDto extends createZodDto(createListSchema) {}
