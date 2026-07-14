import type { AdminOverviewResponse } from '@arcatv/shared';

export interface AdminOverviewReaderPort {
  overview(): Promise<AdminOverviewResponse>;
}

/** Backs GET /admin/overview — platform-wide counters for the dashboard. */
export class GetAdminOverviewUseCase {
  constructor(private readonly deps: { reader: AdminOverviewReaderPort }) {}

  execute(): Promise<AdminOverviewResponse> {
    return this.deps.reader.overview();
  }
}
