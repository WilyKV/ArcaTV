import { listListsResponseSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

export class ListListsResponseDto extends createZodDto(listListsResponseSchema) {}
