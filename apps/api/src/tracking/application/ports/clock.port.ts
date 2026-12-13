/**
 * Injected clock port — mirrors apps/api/src/catalog/application/ports/clock.port.ts:
 * use-cases never call `new Date()`/`Date.now()` directly so they stay
 * deterministic and testable in isolation.
 */
export interface ClockPort {
  now(): Date;
}
