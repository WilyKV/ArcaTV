import { libraryQuerySchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

export class LibraryQueryDto extends createZodDto(libraryQuerySchema) {}
