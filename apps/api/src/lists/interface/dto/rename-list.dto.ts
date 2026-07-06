import { renameListSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

export class RenameListDto extends createZodDto(renameListSchema) {}
