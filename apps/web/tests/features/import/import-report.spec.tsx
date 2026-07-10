/**
 * RED phase — M1 import, tranche T-g.5 (feature UI — ImportReport).
 *
 * Production code under test does not exist yet:
 *   - src/features/import/components/ImportReport.tsx
 *   - i18n keys (BOTH fr.json + en.json):
 *       import.report.success    — COMPLETED headline
 *       import.report.withErrors — COMPLETED_WITH_ERRORS headline
 *       import.report.failed     — FAILED headline
 *       import.report.processed  — {{count}} processed records
 *       import.report.unresolved — {{count}} unresolved records
 *
 * ────────────────────────────────────────────────────────────────────────
 * NOTE FOR THE GREEN-PHASE DEVELOPER — required symbol/contract
 * (src/features/import/components/ImportReport.tsx):
 *
 *   export interface ImportReportProps { readonly job: ImportJobResponse }
 *   export function ImportReport(props: ImportReportProps): JSX.Element
 *
 * Contract asserted below (job is always TERMINAL when this renders):
 *   - COMPLETED               -> t('import.report.success')  + processed count
 *                                via t('import.report.processed', { count }).
 *   - COMPLETED_WITH_ERRORS   -> t('import.report.withErrors') + highlighted
 *                                unresolved count via
 *                                t('import.report.unresolved', { count }).
 *   - FAILED                  -> t('import.report.failed'). No summary assumed.
 *   - The detailed `summary` block is rendered ONLY when
 *     job.summary !== undefined. Wrap it in an element with
 *     data-testid="import-summary" so its presence/absence is assertable.
 *     `summary` is never populated today, so the common path must render
 *     WITHOUT it and without crashing.
 * ────────────────────────────────────────────────────────────────────────
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { ImportJobResponse, ImportSummary } from '@bingelog/shared';

import i18n from '../../../src/i18n/index.js';
import { ImportReport } from '../../../src/features/import/components/ImportReport.js';

const terminalBase: ImportJobResponse = {
  id: '44444444-4444-4444-8444-444444444444',
  status: 'COMPLETED',
  sourceFormat: 'tvtime-gdpr',
  fileName: 'tvtime-export.zip',
  totalRecords: 120,
  processedRecords: 118,
  unresolvedRecords: 2,
  startedAt: new Date().toISOString(),
  completedAt: new Date().toISOString(),
  createdAt: new Date().toISOString(),
};

describe('ImportReport', () => {
  it('should render the success headline and processed count for a COMPLETED job', () => {
    render(<ImportReport job={{ ...terminalBase, status: 'COMPLETED' }} />);

    expect(screen.getByText(i18n.t('import.report.success'))).toBeInTheDocument();
    expect(screen.getByText(i18n.t('import.report.processed', { count: 118 }))).toBeInTheDocument();
  });

  it('should render the withErrors headline and highlight unresolved records for COMPLETED_WITH_ERRORS', () => {
    render(<ImportReport job={{ ...terminalBase, status: 'COMPLETED_WITH_ERRORS' }} />);

    expect(screen.getByText(i18n.t('import.report.withErrors'))).toBeInTheDocument();
    expect(screen.getByText(i18n.t('import.report.unresolved', { count: 2 }))).toBeInTheDocument();
  });

  it('should render the failed headline for a FAILED job', () => {
    render(<ImportReport job={{ ...terminalBase, status: 'FAILED' }} />);

    expect(screen.getByText(i18n.t('import.report.failed'))).toBeInTheDocument();
  });

  it('should NOT render the detailed summary block when job.summary is undefined', () => {
    render(<ImportReport job={{ ...terminalBase, status: 'COMPLETED' }} />);

    expect(screen.queryByTestId('import-summary')).not.toBeInTheDocument();
  });

  it('should render the detailed summary block when job.summary is present', () => {
    const summary: ImportSummary = {
      shows: 12,
      episodesWatched: 340,
      movies: 8,
      favorites: 5,
      ratings: 20,
      lists: 3,
      unresolved: 2,
    };

    render(<ImportReport job={{ ...terminalBase, status: 'COMPLETED_WITH_ERRORS', summary }} />);

    expect(screen.getByTestId('import-summary')).toBeInTheDocument();
  });
});
