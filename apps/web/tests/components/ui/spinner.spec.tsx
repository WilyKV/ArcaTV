/**
 * RED phase — T3 (Module C, front, AppShell + Library screen).
 *
 * Production code under test does not exist yet:
 *   - src/components/ui/Spinner.tsx
 *   - the `common.loading` i18n key
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import i18n from '../../../src/i18n/index.js';
import { Spinner } from '../../../src/components/ui/Spinner.js';

describe('Spinner', () => {
  it('should expose a status role', () => {
    render(<Spinner />);

    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('should be an assertive-free polite live region', () => {
    render(<Spinner />);

    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite');
  });

  it('should display the i18n loading text', () => {
    render(<Spinner />);

    expect(screen.getByRole('status')).toHaveTextContent(i18n.t('common.loading'));
  });
});
