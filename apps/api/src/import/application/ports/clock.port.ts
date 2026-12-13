/**
 * Injected clock port — mirrors catalog/tracking's own local `ClockPort`
 * (`{ now(): Date }`): use-cases never call `new Date()` directly so they
 * stay deterministic and testable in isolation. Unlike those two modules,
 * this one's clock IS wired through Nest DI (`ProcessImportJobUseCase`
 * needs it at construction time via a factory provider), so it gets a
 * `Symbol` DI token too, matching every other port in this directory.
 */
export interface ClockPort {
  now(): Date;
}

/** DI token for `ClockPort` (an interface, erased at runtime). */
export const CLOCK = Symbol('CLOCK');
