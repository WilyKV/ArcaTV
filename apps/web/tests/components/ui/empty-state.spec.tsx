/**
 * RED phase — T3 (Module C, front, AppShell + Library screen).
 *
 * Production code under test does not exist yet:
 *   - src/components/ui/EmptyState.tsx
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { EmptyState } from '../../../src/components/ui/EmptyState.js';

describe('EmptyState', () => {
  it('should render the title', () => {
    render(<EmptyState title="Nothing here" />);

    expect(screen.getByText('Nothing here')).toBeInTheDocument();
  });

  it('should render the description when provided', () => {
    render(<EmptyState title="Nothing here" description="Try adding something" />);

    expect(screen.getByText('Try adding something')).toBeInTheDocument();
  });

  it('should not render a description when none is provided', () => {
    render(<EmptyState title="Nothing here" />);

    expect(screen.queryByText('Try adding something')).not.toBeInTheDocument();
  });

  it('should render the given action', () => {
    render(<EmptyState title="Nothing here" action={<a href="/search">Search</a>} />);

    expect(screen.getByRole('link', { name: 'Search' })).toBeInTheDocument();
  });
});
