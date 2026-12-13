import type { ClockPort } from '../application/ports/clock.port.js';

/**
 * Thin wrapper around `Date.now()` so use-cases never call `new Date()`
 * directly. Module-local copy — mirrors `catalog`'s and `tracking`'s own
 * `SystemClock`, not shared across module boundaries.
 */
export class SystemClock implements ClockPort {
  now(): Date {
    return new Date();
  }
}
