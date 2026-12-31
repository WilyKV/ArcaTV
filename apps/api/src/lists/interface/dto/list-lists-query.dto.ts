import { listListsQuerySchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class ListListsQueryDto extends createZodDto(listListsQuerySchema) {}
