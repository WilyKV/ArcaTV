import { watchProvidersQuerySchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class WatchProvidersQueryDto extends createZodDto(watchProvidersQuerySchema) {}
