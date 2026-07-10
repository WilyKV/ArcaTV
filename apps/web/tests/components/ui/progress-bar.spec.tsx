/**
 * RED phase — M1 import, tranche T-g.4 (generic UI — ProgressBar).
 *
 * Production code under test does not exist yet:
 *   - src/components/ui/ProgressBar.tsx
 *
 * ────────────────────────────────────────────────────────────────────────
 * NOTE FOR THE GREEN-PHASE DEVELOPER — required symbol/contract
 * (src/components/ui/ProgressBar.tsx):
 *
 *   export interface ProgressBarProps {
 *     readonly value: number;
 *     readonly max: number;
 *     readonly label?: string;
 *   }
 *   export function ProgressBar(props: ProgressBarProps): JSX.Element
 *
 * Accessibility / behaviour contract asserted below:
 *   - root element has role="progressbar" and aria-valuemin="0".
 *   - `label`, when provided, is exposed as the progressbar's accessible
 *     name (aria-label) so getByRole('progressbar', { name }) resolves it.
 *   - DETERMINATE mode (max > 0):
 *       aria-valuenow={value}, aria-valuemax={max}.
 *       The visual fill width may be computed as value/max*100%.
 *   - INDETERMINATE mode (max <= 0, e.g. totalRecords unknown yet):
 *       NO aria-valuenow attribute at all (ARIA convention for
 *       "indeterminate"), and the element carries data-indeterminate="true"
 *       (used by the "pulse" animation). NEVER divide by zero — the rendered
 *       markup must contain no "NaN" width. A `data-indeterminate="false"`
 *       (or the attribute omitted) is expected in determinate mode.
 * ────────────────────────────────────────────────────────────────────────
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ProgressBar } from '../../../src/components/ui/ProgressBar.js';

describe('ProgressBar', () => {
  describe('determinate (max > 0)', () => {
    it('should expose a progressbar role with min/now/max ARIA values', () => {
      render(<ProgressBar value={40} max={120} />);

      const bar = screen.getByRole('progressbar');
      expect(bar).toHaveAttribute('aria-valuemin', '0');
      expect(bar).toHaveAttribute('aria-valuenow', '40');
      expect(bar).toHaveAttribute('aria-valuemax', '120');
    });

    it('should use the label as the accessible name when provided', () => {
      render(<ProgressBar value={3} max={10} label="Import progress" />);

      expect(screen.getByRole('progressbar', { name: 'Import progress' })).toBeInTheDocument();
    });

    it('should never render a NaN width', () => {
      const { container } = render(<ProgressBar value={40} max={120} />);

      expect(container.innerHTML).not.toContain('NaN');
    });
  });

  describe('indeterminate (max === 0)', () => {
    it('should still expose the progressbar role', () => {
      render(<ProgressBar value={0} max={0} />);

      expect(screen.getByRole('progressbar')).toBeInTheDocument();
    });

    it('should omit aria-valuenow (ARIA "indeterminate" convention)', () => {
      render(<ProgressBar value={0} max={0} />);

      expect(screen.getByRole('progressbar')).not.toHaveAttribute('aria-valuenow');
    });

    it('should flag itself as indeterminate for the pulse animation', () => {
      render(<ProgressBar value={0} max={0} />);

      expect(screen.getByRole('progressbar')).toHaveAttribute('data-indeterminate', 'true');
    });

    it('should never divide by zero / render a NaN width', () => {
      const { container } = render(<ProgressBar value={5} max={0} />);

      expect(container.innerHTML).not.toContain('NaN');
    });
  });
});
