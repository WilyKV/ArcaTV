import { healthResponseSchema, type HealthResponse } from '@bingelog/shared';

const API_BASE_URL: string = import.meta.env['VITE_API_BASE_URL'] ?? 'http://localhost:3080/api/v1';

/**
 * Fetches GET /health and validates the response against the shared Zod
 * contract, so a malformed/unexpected API response fails loudly in the UI
 * layer rather than silently rendering `undefined` fields.
 */
export async function fetchHealth(): Promise<HealthResponse> {
  const response = await fetch(`${API_BASE_URL}/health`);

  if (!response.ok) {
    throw new Error(`Health check failed with status ${response.status}`);
  }

  const payload: unknown = await response.json();
  return healthResponseSchema.parse(payload);
}
