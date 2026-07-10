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
import { render, screen, within } from '@testing-library/react';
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

  /**
   * ──────────────────────────────────────────────────────────────────────
   * m1 — summary block labels must go through i18n (currently hard-coded
   * English: "shows"/"episodes"/"movies"/"favorites"/"ratings"/"lists").
   *
   * NOTE FOR THE GREEN-PHASE DEVELOPER — i18n the six <dt> labels of the
   * `import-summary` <dl>. The mapping between importSummarySchema fields and
   * the new keys (see import-i18n.spec.ts for the fr/en symmetry lock):
   *
   *     shows           -> import.report.summary.shows
   *     episodesWatched -> import.report.summary.episodes
   *     movies          -> import.report.summary.movies
   *     favorites       -> import.report.summary.favorites
   *     ratings         -> import.report.summary.ratings
   *     lists           -> import.report.summary.lists
   *
   * (importSummarySchema also carries `unresolved`, but the report surfaces it
   * via the existing import.report.unresolved line, not inside this block.)
   *
   * Each <dt> must render t('import.report.summary.<key>') instead of the raw
   * English word. This test asserts the translated labels appear; while the
   * keys are missing, t() returns the raw key string (e.g.
   * "import.report.summary.shows"), which is NOT in the DOM → RED.
   * ──────────────────────────────────────────────────────────────────────
   */
  it('should render the summary block labels via i18n (no hard-coded English)', () => {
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

    const block = within(screen.getByTestId('import-summary'));
    expect(block.getByText(i18n.t('import.report.summary.shows'))).toBeInTheDocument();
    expect(block.getByText(i18n.t('import.report.summary.episodes'))).toBeInTheDocument();
    expect(block.getByText(i18n.t('import.report.summary.movies'))).toBeInTheDocument();
    expect(block.getByText(i18n.t('import.report.summary.favorites'))).toBeInTheDocument();
    expect(block.getByText(i18n.t('import.report.summary.ratings'))).toBeInTheDocument();
    expect(block.getByText(i18n.t('import.report.summary.lists'))).toBeInTheDocument();
  });
});
