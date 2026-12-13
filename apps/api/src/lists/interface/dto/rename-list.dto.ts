import { renameListSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class RenameListDto extends createZodDto(renameListSchema) {}
