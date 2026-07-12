import { listListsResponseSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class ListListsResponseDto extends createZodDto(listListsResponseSchema) {}
