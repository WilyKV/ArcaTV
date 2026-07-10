import { accountExportSchema, type AccountExport } from '@bingelog/shared';

export interface AccountDataExporterPort {
  exportForUser(userId: string): Promise<AccountExport>;
}

export interface ExportAccountDataUseCaseDeps {
  exporter: AccountDataExporterPort;
}

/**
 * Orchestrates GET /api/v1/auth/me/export (Module D / RGPD — right to data
 * portability). Thin: the whole cross-table join/reconstruction (tracked
 * items, watched episodes, ratings, favorites, lists — each identified by its
 * TMDB identity) is delegated to the injected `AccountDataExporterPort`; this
 * use-case only re-validates the result via `accountExportSchema.parse(...)`
 * as a defensive regression guard, exactly like `AccountController.me`'s
 * `meResponseSchema.parse(user)` call.
 */
export class ExportAccountDataUseCase {
  constructor(private readonly deps: ExportAccountDataUseCaseDeps) {}

  async execute(userId: string): Promise<AccountExport> {
    const data = await this.deps.exporter.exportForUser(userId);
    return accountExportSchema.parse(data);
  }
}
