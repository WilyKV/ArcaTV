import { libraryQuerySchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class LibraryQueryDto extends createZodDto(libraryQuerySchema) {}
