/**
 * Generates opaque, unique string identifiers (e.g. a refresh token family
 * id). Kept as an injected port — like ClockPort and the token/refresh
 * services — so the application layer never reaches for a Node built-in
 * directly, keeping use-cases deterministic and testable in isolation.
 */
export interface IdGeneratorPort {
  generate(): string;
}
