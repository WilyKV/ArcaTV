import type { INestApplication } from '@nestjs/common';
import { json, type Express } from 'express';

export function mountMarathonShareBodyParser(app: INestApplication): void {
  // A local marathon can send up to 500 targets and viewing summaries alongside its 90 KiB cover.
  const server = app.getHttpAdapter().getInstance() as Express;
  server.put('/api/v1/lists/:listId/share', json({ limit: '160kb' }));
}
