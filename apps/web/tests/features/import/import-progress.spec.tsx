/**
 * RED phase — M1 import, tranche T-g.5 (feature UI — ImportProgress).
 *
 * Production code under test does not exist yet:
 *   - src/features/import/components/ImportProgress.tsx
 *   - i18n key (BOTH fr.json + en.json):
 *       import.progress.records — with {{done}} and {{total}} interpolation.
 *
 * ────────────────────────────────────────────────────────────────────────
 * NOTE FOR THE GREEN-PHASE DEVELOPER — required symbol/contract
 * (src/features/import/components/ImportProgress.tsx):
 *
 *   export interface ImportProgressProps { readonly job: ImportJobResponse }
 *   export function ImportProgress(props: ImportProgressProps): JSX.Element
 *
 * Contract asserted below. The component composes existing pieces:
 *   - <StatusBadge status={job.status} />
 *   - <ProgressBar value={job.processedRecords} max={job.totalRecords ?? 0} />
 *       => totalRecords null renders the ProgressBar in INDETERMINATE mode
 *          (no aria-valuenow, data-indeterminate="true").
 *   - a line of text: t('import.progress.records', {
 *         done: job.processedRecords, total: job.totalRecords ?? 0 })
 * ────────────────────────────────────────────────────────────────────────
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { ImportJobResponse } from '@bingelog/shared';

import i18n from '../../../src/i18n/index.js';
import { ImportProgress } from '../../../src/features/import/components/ImportProgress.js';

const baseJob: ImportJobResponse = {
  id: '33333333-3333-4333-8333-333333333333',
  status: 'PROCESSING',
  sourceFormat: 'tvtime-gdpr',
  fileName: 'tvtime-export.zip',
  totalRecords: 120,
  processedRecords: 40,
  unresolvedRecords: 0,
  startedAt: new Date().toISOString(),
  completedAt: null,
  createdAt: new Date().toISOString(),
};

describe('ImportProgress', () => {
  it('should render the i18n status badge for the job status', () => {
    render(<ImportProgress job={baseJob} />);

    expect(screen.getByText(i18n.t('import.status.PROCESSING'))).toBeInTheDocument();
  });

  it('should render a determinate progress bar driven by processed/total records', () => {
    render(<ImportProgress job={baseJob} />);

    const bar = screen.getByRole('progressbar');
    expect(bar).toHaveAttribute('aria-valuenow', '40');
    expect(bar).toHaveAttribute('aria-valuemax', '120');
  });

  it('should render the records progress text', () => {
    render(<ImportProgress job={baseJob} />);

    expect(
      screen.getByText(i18n.t('import.progress.records', { done: 40, total: 120 })),
    ).toBeInTheDocument();
  });

  it('should render an indeterminate progress bar when totalRecords is null', () => {
    render(<ImportProgress job={{ ...baseJob, status: 'PENDING', totalRecords: null, processedRecords: 0 }} />);

    const bar = screen.getByRole('progressbar');
    expect(bar).not.toHaveAttribute('aria-valuenow');
    expect(bar).toHaveAttribute('data-indeterminate', 'true');
  });
});
