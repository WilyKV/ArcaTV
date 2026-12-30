import { z } from 'zod';

/**
 * docker-compose always sets these env vars, even when the underlying .env
 * value is blank (`TMDB_API_KEY: ${TMDB_API_KEY:-}` resolves to `""`, not
 * "unset"). Treat an empty string the same as "not provided" so genuinely
 * optional keys don't fail validation just because compose forwarded them.
 */
const optionalString = (schema: z.ZodString) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

/**
 * Validates process.env at bootstrap. Fails fast with a clear error instead of
 * surfacing obscure runtime failures deep inside a module (e.g. a missing
 * DATABASE_URL only breaking on the first Prisma query).
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT_INTERNAL: z.coerce.number().int().positive().default(3000),
  CORS_ORIGIN: z.string().min(1).default('http://localhost:5181'),
  MCP_PUBLIC_ORIGIN: optionalString(z.string().url()),
  DATABASE_URL: optionalString(z.string().min(1)),
  JWT_ACCESS_SECRET: optionalString(z.string().min(32)),
  TOTP_ENCRYPTION_KEY: optionalString(z.string().regex(/^[0-9a-f]{64}$/iu)),
  TMDB_API_KEY: optionalString(z.string().min(1)),
  TMDB_API_BASE_URL: optionalString(z.string().url()),
  SENTRY_DSN: optionalString(z.string()),
  AUTH_ALLOWED_EMAILS: optionalString(z.string().min(1)),
  ARCATV_BEHIND_PROXY: z.enum(['true', 'false']).default('false'),
  /** CSV of admin emails granted cloud storage (server-DB persistence). Empty = nobody. */
  AUTH_ADMIN_EMAILS: optionalString(z.string().min(1)),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${details}`);
  }
  if (parsed.data.NODE_ENV === 'production') {
    const emails = parsed.data.AUTH_ALLOWED_EMAILS?.split(',').map((email) => email.trim()) ?? [];
    if (emails.length === 0 || !emails.every((email) => z.email().safeParse(email).success)) {
      throw new Error('Production requires AUTH_ALLOWED_EMAILS with at least one valid pilot address');
    }
  }
  return parsed.data;
}
