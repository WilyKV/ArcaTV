/**
 * Programmer-error guard for exhaustive `switch` dispatch over the
 * `ImportItem` union. By construction, every legitimate call site passes a
 * value TypeScript has already narrowed to `never` — reaching this function
 * proves a case was missed at compile time. Unlike every parser in this
 * module, this function is allowed to throw unconditionally: it signals a
 * programmer error, not a data-quality issue.
 */
export function assertNever(value: never): never {
  throw new Error(`Unreachable case: ${JSON.stringify(value)}`);
}
