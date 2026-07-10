/**
 * RED phase — M1 import, tranche T-g.4 (feature UI — StatusBadge).
 *
 * Production code under test does not exist yet:
 *   - src/features/import/components/StatusBadge.tsx
 *   - the `import.status.*` i18n keys (PENDING, PROCESSING, COMPLETED,
 *     COMPLETED_WITH_ERRORS, FAILED) — must exist in BOTH fr.json and en.json.
 *
 * ────────────────────────────────────────────────────────────────────────
 * NOTE FOR THE GREEN-PHASE DEVELOPER — required symbol/contract
 * (src/features/import/components/StatusBadge.tsx):
 *
 *   export interface StatusBadgeProps { readonly status: ImportStatus }
 *   export function StatusBadge(props: StatusBadgeProps): JSX.Element
 *
 * Contract asserted below:
 *   - The visible label is t('import.status.' + status) (i18n, never
 *     hardcoded copy).
 *   - The badge root element carries data-status={status} (machine-readable
 *     hook used by these tests to reach the element regardless of copy).
 *   - Each status maps to a DISTINCT colour className (implement as a
 *     Record<ImportStatus, string>), so the five rendered badges have five
 *     different className strings.
 * ────────────────────────────────────────────────────────────────────────
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ImportStatus } from '@bingelog/shared';

import i18n from '../../../src/i18n/index.js';
import { StatusBadge } from '../../../src/features/import/components/StatusBadge.js';

const allStatuses = Object.values(ImportStatus);

describe('StatusBadge', () => {
  it.each(allStatuses)('should render the i18n label for status %s', (status) => {
    render(<StatusBadge status={status} />);

    expect(screen.getByText(i18n.t(`import.status.${status}`))).toBeInTheDocument();
  });

  it.each(allStatuses)('should expose data-status="%s" on the badge', (status) => {
    render(<StatusBadge status={status} />);

    const badge = screen.getByText(i18n.t(`import.status.${status}`));
    expect(badge.closest('[data-status]')).toHaveAttribute('data-status', status);
  });

  it('should give each status a distinct colour className', () => {
    const classNames = allStatuses.map((status) => {
      const { container } = render(<StatusBadge status={status} />);
      const badge = container.querySelector('[data-status]');
      return badge?.getAttribute('class') ?? '';
    });

    expect(new Set(classNames).size).toBe(allStatuses.length);
  });
});
