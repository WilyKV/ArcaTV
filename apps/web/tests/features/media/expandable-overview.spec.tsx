/**
 * ExpandableOverview — the movie/show synopsis clamped to three lines with a
 * "voir plus / voir moins" toggle. Pure presentational component (only i18n
 * context, no query/router), rendered in isolation.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import i18n from '../../../src/i18n/index.js';
import { ExpandableOverview } from '../../../src/features/media/components/ExpandableOverview.js';

const LONG_TEXT = 'A'.repeat(400);
const SHORT_TEXT = 'A short synopsis.';

describe('ExpandableOverview', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('renders nothing when the text is null', () => {
    const { container } = render(<ExpandableOverview text={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing when the text is only whitespace', () => {
    const { container } = render(<ExpandableOverview text="   " />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the text with no toggle for a short synopsis', () => {
    render(<ExpandableOverview text={SHORT_TEXT} />);
    expect(screen.getByText(SHORT_TEXT)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('clamps a long synopsis to three lines and offers a "show more" toggle', () => {
    render(<ExpandableOverview text={LONG_TEXT} />);
    const paragraph = screen.getByText(LONG_TEXT);
    expect(paragraph).toHaveClass('line-clamp-3');
    expect(screen.getByRole('button', { name: i18n.t('media.showMore') })).toHaveAttribute('aria-expanded', 'false');
  });

  it('expands and collapses on toggle, swapping the label and the clamp', async () => {
    const user = userEvent.setup();
    render(<ExpandableOverview text={LONG_TEXT} />);

    await user.click(screen.getByRole('button', { name: i18n.t('media.showMore') }));
    expect(screen.getByText(LONG_TEXT)).not.toHaveClass('line-clamp-3');
    const collapse = screen.getByRole('button', { name: i18n.t('media.showLess') });
    expect(collapse).toHaveAttribute('aria-expanded', 'true');

    await user.click(collapse);
    expect(screen.getByText(LONG_TEXT)).toHaveClass('line-clamp-3');
    expect(screen.getByRole('button', { name: i18n.t('media.showMore') })).toBeInTheDocument();
  });
});
