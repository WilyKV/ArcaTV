/** Thin wrapper around `Date.now()` so use-cases never call `new Date()` directly. */
export class SystemClock {
  now(): Date {
    return new Date();
  }
}
