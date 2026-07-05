import { z } from 'zod';

/**
 * Contract for GET /api/v1/health. Kept intentionally minimal (M0 scope): no
 * business/domain data, just enough to prove the API is up and to be extended
 * later with dependency checks (DB, TMDB) without breaking existing consumers.
 */
export const healthResponseSchema = z.object({
  status: z.literal('ok'),
  uptimeSeconds: z.number().nonnegative(),
  timestamp: z.string().datetime(),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
