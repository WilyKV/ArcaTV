/**
 * Injected clock port — like account's LoginClockPort/RefreshClockPort, kept
 * as a port so use-cases never call `new Date()`/`Date.now()` directly and
 * stay deterministic and testable in isolation. Factored out of
 * get-or-sync-show.use-case.ts (the only current consumer) so any future
 * catalog use-case needing "now" imports the same declaration instead of
 * re-declaring an identical `{ now(): Date }` shape.
 */
export interface ClockPort {
  now(): Date;
}
