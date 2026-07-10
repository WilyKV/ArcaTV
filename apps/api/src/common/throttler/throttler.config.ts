import type { ThrottlerModuleOptions } from '@nestjs/throttler';

/**
 * The single, app-wide set of named `@nestjs/throttler` throttlers
 * (InitialPrompt.md §10): `'default'` guards `/auth/*` (login/register — see
 * account.controller.ts), `'catalog-search'` guards `/catalog/search`,
 * `'catalog-detail'` guards `/catalog/shows/:tmdbId` and `/catalog/movies/
 * :tmdbId` (see catalog.controller.ts).
 *
 * WHY THIS LIVES HERE INSTEAD OF A SINGLE `ThrottlerModule.forRoot()` CALL IN
 * `AppModule`: `@nestjs/throttler`'s `ThrottlerModule` is `@Global()`, and
 * Nest computes each *dynamic* module's identity from a hash of its own
 * metadata (its `providers`, derived from the options passed to
 * `forRoot()`) — not from the call site. Two `ThrottlerModule.forRoot()`
 * calls with *different* options therefore become two distinct global module
 * instances, each exporting its own `THROTTLER_OPTIONS`/`ThrottlerStorage`
 * provider under the same token; every `ThrottlerGuard` in the app then
 * resolves against whichever instance Nest happens to pick, silently
 * applying the WRONG named-throttler config to unrelated routes (observed as
 * `/auth/login` never reaching 429 while `/catalog/search` 429'd far too
 * early). Conversely, two `forRoot()` calls with the *exact same* options
 * hash identically, so Nest treats them as the SAME module instance — no
 * conflict, regardless of which modules import it or in what order.
 *
 * `AccountModule` and `CatalogModule` each import
 * `ThrottlerModule.forRoot(THROTTLER_CONFIG)` with this single shared
 * constant so that:
 *   - each module stays independently testable (e.g.
 *     `apps/api/test/account.integration-spec.ts` builds `AccountModule`
 *     directly, without `AppModule` — it still needs its own
 *     `THROTTLER_OPTIONS` provider to satisfy `ThrottlerGuard`'s DI);
 *   - composed together under `AppModule` (every e2e/integration spec that
 *     boots the real app), both registrations hash identically and collapse
 *     into one shared global instance, so `'default'` and `'catalog-search'`
 *     coexist correctly instead of clobbering each other.
 */
export const THROTTLER_CONFIG: ThrottlerModuleOptions = [
  { name: 'default', ttl: 60_000, limit: 20 },
  { name: 'catalog-search', ttl: 60_000, limit: 30 },
  { name: 'catalog-detail', ttl: 60_000, limit: 60 },
  { name: 'tracking-mutation', ttl: 60_000, limit: 120 },
  { name: 'favorites-mutation', ttl: 60_000, limit: 120 },
  { name: 'lists-mutation', ttl: 60_000, limit: 120 },
  { name: 'ratings-mutation', ttl: 60_000, limit: 120 },
  { name: 'import-mutation', ttl: 60_000, limit: 20 },
];
