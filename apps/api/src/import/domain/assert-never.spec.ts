import { describe, expect, it } from '@jest/globals';

import { assertNever } from './assert-never.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — tranche T-d1 (assertNever util)
 * ============================================================================
 * Confirmed by repo-wide search: NO `assertNever` utility exists anywhere in
 * this codebase yet (not in `apps/api/src`, not in `packages/shared/src`) —
 * this is a genuinely new file, not a duplicate of an existing helper.
 *
 * Expected contract for the (not-yet-written) production code:
 *
 *   // apps/api/src/import/domain/assert-never.ts
 *   export function assertNever(value: never): never {
 *     throw new Error(`Unreachable case: ${JSON.stringify(value)}`);
 *   }
 *
 * PURPOSE / FUTURE WIRING (not part of this tranche): this exists so a
 * future exhaustive `switch (item.kind) { ... default: return
 * assertNever(item); }` dispatch — over the full `ImportItem` union,
 * including this tranche's new `watched-movie` and `favorited-series`
 * variants — gets a compile-time error if a new `ImportItem` kind is added
 * without updating the switch. That orchestrator/dispatch switch is T-d4's
 * responsibility, NOT this tranche's (T-d1 only adds the parsers + the
 * status mapper + this small util) — do not build the dispatch switch here.
 *
 * This is the one function in the `import` domain that IS allowed to throw
 * unconditionally: by construction, every legitimate call site passes a
 * value TypeScript has already narrowed to `never` (i.e. reaching it proves
 * a case was missed), so the exception is a programmer-error signal, not a
 * data-quality signal — it must NOT be tolerant the way every parser in this
 * module is.
 * ============================================================================
 */

describe('assertNever', () => {
  it('throws when called (unreachable-case programmer-error guard)', () => {
    // Arrange
    const unexpectedValue = 'this-should-never-happen' as never;

    // Act & Assert
    expect(() => assertNever(unexpectedValue)).toThrow();
  });

  it('includes the offending value in the thrown error message, to aid debugging', () => {
    // Arrange
    const unexpectedValue = { kind: 'some-unhandled-kind' } as unknown as never;

    // Act & Assert
    expect(() => assertNever(unexpectedValue)).toThrow(/some-unhandled-kind/);
  });
});
