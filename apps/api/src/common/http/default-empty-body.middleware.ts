import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

/**
 * Express 5 (vendored by @nestjs/platform-express 11, migrated off Express 4)
 * no longer defaults `req.body` to `{}` when a request carries no body /
 * `Content-Type` header — it's left `undefined` (Express 4's bundled
 * `body-parser` always set `{}` in that case). Routes whose Zod body schema
 * is fully optional (e.g. `POST .../episodes/:id/watched` with no payload —
 * see `markEpisodeWatchedBodySchema` in @bingelog/shared) relied on that
 * Express 4 default to satisfy `.strict()` object validation; without it they
 * now 400 on a request that used to succeed. Registered globally in
 * `AppModule` (rather than patched per-DTO/controller) so both the real
 * bootstrap (`main.ts`) and every e2e test's hand-rolled `createNestApplication()`
 * get the same, previously-implicit contract.
 */
@Injectable()
export class DefaultEmptyBodyMiddleware implements NestMiddleware {
  use(req: Request, _res: Response, next: NextFunction): void {
    req.body ??= {};
    next();
  }
}
