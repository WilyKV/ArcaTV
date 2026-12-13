import * as argon2 from 'argon2';

/**
 * argon2id password hashing (InitialPrompt.md §6/§10). Cost parameters
 * default to OWASP's current minimum recommendation for argon2id
 * (m=19456 KiB, t=2, p=1) and are overridable — tests lower them to keep the
 * unit suite fast.
 */
export interface Argon2PasswordHasherConfig {
  memoryCost?: number;
  timeCost?: number;
  parallelism?: number;
}

const DEFAULT_MEMORY_COST = 19_456;
const DEFAULT_TIME_COST = 2;
const DEFAULT_PARALLELISM = 1;

export class Argon2PasswordHasher {
  private readonly memoryCost: number;
  private readonly timeCost: number;
  private readonly parallelism: number;

  constructor(config: Argon2PasswordHasherConfig = {}) {
    this.memoryCost = config.memoryCost ?? DEFAULT_MEMORY_COST;
    this.timeCost = config.timeCost ?? DEFAULT_TIME_COST;
    this.parallelism = config.parallelism ?? DEFAULT_PARALLELISM;
  }

  async hash(plain: string): Promise<string> {
    return argon2.hash(plain, {
      type: argon2.argon2id,
      memoryCost: this.memoryCost,
      timeCost: this.timeCost,
      parallelism: this.parallelism,
    });
  }

  async verify(hash: string, plain: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, plain);
    } catch {
      // Malformed/foreign hash: treat as "does not match" rather than crash.
      return false;
    }
  }
}
