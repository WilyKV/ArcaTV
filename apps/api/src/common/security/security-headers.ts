import type { INestApplication } from '@nestjs/common';
import helmet from 'helmet';
import type { NextFunction, Request, Response } from 'express';

/**
 * Restrictive browser-feature policy (InitialPrompt.md §10). Disables
 * geolocation/camera/microphone/payment access for every origin — this app
 * never needs any of them, so there is no reason to leave them available to
 * an embedding/XSS-injected script.
 */
const PERMISSIONS_POLICY = 'geolocation=(), camera=(), microphone=(), payment=()';

function permissionsPolicyMiddleware(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('Permissions-Policy', PERMISSIONS_POLICY);
  next();
}

/**
 * Applies the app's security-header middleware chain (CSP, X-Content-Type-
 * Options, Referrer-Policy, Permissions-Policy, ...) to `app`. Extracted out
 * of main.ts so the real bootstrap and tests exercise the exact same
 * configuration — no risk of the two drifting apart (InitialPrompt.md §10).
 */
export function configureSecurityHeaders(app: INestApplication): void {
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          imgSrc: ["'self'", 'data:', 'https://image.tmdb.org'],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          baseUri: ["'self'"],
        },
      },
      referrerPolicy: { policy: 'no-referrer' },
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );

  app.use(permissionsPolicyMiddleware);
}
