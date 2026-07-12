import { watchProvidersQuerySchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

export class WatchProvidersQueryDto extends createZodDto(watchProvidersQuerySchema) {}
