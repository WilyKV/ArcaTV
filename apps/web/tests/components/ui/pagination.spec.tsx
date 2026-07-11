/**
 * RED phase — Library pagination (Module C, front).
 *
 * BUG under repair: the library only ever shows the first page (20 items,
 * DEFAULT_LIBRARY_PAGE_SIZE) of the user's tracked items, with no way to reach
 * the rest. The backend already returns { page, pageSize, totalItems,
 * totalPages, items } (libraryResponseSchema) and useLibrary already accepts a
 * `page` param — what is missing is a UI control to move between pages.
 *
 * Production code under test does not exist yet:
 *   - src/components/ui/Pagination.tsx
 *
 * ────────────────────────────────────────────────────────────────────────
 * NOTE FOR THE GREEN-PHASE DEVELOPER — required symbol/contract
 * (src/components/ui/Pagination.tsx):
 *
 *   export interface PaginationProps {
 *     readonly page: number;                        // 1-based current page
 *     readonly totalPages: number;                  // from libraryResponseSchema
 *     readonly onPageChange: (page: number) => void;
 *   }
 *   export function Pagination(props: PaginationProps): JSX.Element | null
 *
 * Design decisions baked into these tests (documented so Green matches them):
 *
 *   - GENERIC, reusable UI primitive (lives in components/ui, not the library
 *     feature) so future paged screens (favorites, search) can reuse it. Its
 *     copy therefore lives under a shared i18n namespace, `common.pagination.*`
 *     (NOT `library.pagination.*`) — see pagination-i18n.spec.ts.
 *
 *   - Page-based navigation (matches the page/totalPages contract), not
 *     offset/cursor. Previous → onPageChange(page - 1); Next → onPageChange(
 *     page + 1). The component is CONTROLLED and STATELESS: it never holds its
 *     own page state, it only reports the requested page upward.
 *
 *   - "Précédent"/"Previous" is disabled (native `disabled`) at page === 1;
 *     "Suivant"/"Next" is disabled at page === totalPages. A disabled control
 *     must NOT call onPageChange.
 *
 *   - Accessible names come from i18n aria-labels: common.pagination.previous
 *     and common.pagination.next (so getByRole('button', { name }) resolves
 *     them regardless of whether the visible affordance is text or an icon).
 *
 *   - RENDER-NOTHING rule: when totalPages <= 1 there is nothing to paginate,
 *     so the component returns null (renders no controls at all). This keeps
 *     small libraries visually clean and is the behaviour LibraryPage relies
 *     on (library-page.spec.tsx asserts the single-page case shows no
 *     controls).
 *
 * i18n keys required (see pagination-i18n.spec.ts for the fr/en symmetry lock):
 *   common.pagination.previous       — aria-label of the "previous" button
 *   common.pagination.next           — aria-label of the "next" button
 *   common.pagination.pageIndicator  — "Page {{page}} / {{total}}"
 *                                       (interpolation vars: `page`, `total`)
 * ────────────────────────────────────────────────────────────────────────
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

// Side-effect import: initialises the singleton i18next instance so the
// component's useTranslation() resolves keys (default lng 'fr') without a
// provider, mirroring the other component specs in this folder.
import i18n from '../../../src/i18n/index.js';
import { Pagination } from '../../../src/components/ui/Pagination.js';

const previousName = i18n.t('common.pagination.previous');
const nextName = i18n.t('common.pagination.next');

describe('Pagination', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should render the current page indicator via the i18n key', () => {
    render(<Pagination page={2} totalPages={5} onPageChange={vi.fn()} />);

    expect(screen.getByText(i18n.t('common.pagination.pageIndicator', { page: 2, total: 5 }))).toBeInTheDocument();
  });

  it('should expose accessible names for the previous and next controls', () => {
    render(<Pagination page={2} totalPages={5} onPageChange={vi.fn()} />);

    expect(screen.getByRole('button', { name: previousName })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: nextName })).toBeInTheDocument();
  });

  it('should disable the previous control on the first page', () => {
    render(<Pagination page={1} totalPages={5} onPageChange={vi.fn()} />);

    expect(screen.getByRole('button', { name: previousName })).toBeDisabled();
    expect(screen.getByRole('button', { name: nextName })).toBeEnabled();
  });

  it('should disable the next control on the last page', () => {
    render(<Pagination page={5} totalPages={5} onPageChange={vi.fn()} />);

    expect(screen.getByRole('button', { name: nextName })).toBeDisabled();
    expect(screen.getByRole('button', { name: previousName })).toBeEnabled();
  });

  it('should request the previous page when the previous control is clicked', async () => {
    const onPageChange = vi.fn();
    const user = userEvent.setup();
    render(<Pagination page={3} totalPages={5} onPageChange={onPageChange} />);

    await user.click(screen.getByRole('button', { name: previousName }));

    expect(onPageChange).toHaveBeenCalledExactlyOnceWith(2);
  });

  it('should request the next page when the next control is clicked', async () => {
    const onPageChange = vi.fn();
    const user = userEvent.setup();
    render(<Pagination page={3} totalPages={5} onPageChange={onPageChange} />);

    await user.click(screen.getByRole('button', { name: nextName }));

    expect(onPageChange).toHaveBeenCalledExactlyOnceWith(4);
  });

  it('should not call onPageChange when the disabled previous control is clicked', async () => {
    const onPageChange = vi.fn();
    const user = userEvent.setup();
    render(<Pagination page={1} totalPages={5} onPageChange={onPageChange} />);

    await user.click(screen.getByRole('button', { name: previousName }));

    expect(onPageChange).not.toHaveBeenCalled();
  });

  it('should not call onPageChange when the disabled next control is clicked', async () => {
    const onPageChange = vi.fn();
    const user = userEvent.setup();
    render(<Pagination page={5} totalPages={5} onPageChange={onPageChange} />);

    await user.click(screen.getByRole('button', { name: nextName }));

    expect(onPageChange).not.toHaveBeenCalled();
  });

  it('should render nothing when there is only a single page', () => {
    const { container } = render(<Pagination page={1} totalPages={1} onPageChange={vi.fn()} />);

    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByRole('button', { name: previousName })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: nextName })).not.toBeInTheDocument();
  });

  it('should render nothing when there are zero pages (empty result)', () => {
    const { container } = render(<Pagination page={1} totalPages={0} onPageChange={vi.fn()} />);

    expect(container).toBeEmptyDOMElement();
  });
});
