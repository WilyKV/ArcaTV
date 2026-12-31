import { accountExportSchema, type AccountExport } from '@arcatv/shared';

import { apiRequestParsed } from '../client.js';

/**
 * GET /auth/me/export — the authenticated user's full data export (RGPD, right
 * to portability): a flat JSON snapshot of tracked items, watched episodes,
 * ratings, favorites and lists. Cloud-side counterpart of the local-first
 * ArcaTV .json backup; the UI offers it to cloud accounts (whose data lives
 * server-side) so everyone can download their data.
 */
export async function exportAccountData(): Promise<AccountExport> {
  return apiRequestParsed(accountExportSchema, '/auth/me/export', { auth: true, query: { shareProgress: 'true' } });
}
