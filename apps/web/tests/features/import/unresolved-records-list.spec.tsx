/**
 * RED phase — Feature B (front): UnresolvedRecordsList.
 *
 * Production code under test does not exist yet:
 *   - src/features/import/components/UnresolvedRecordsList.tsx
 *   - src/features/import/lib/records-csv.ts        (recordsToCsv — real, NOT mocked)
 *   - src/lib/browser/download-file.ts              (downloadTextFile — mocked/spied)
 *   - i18n keys (BOTH fr.json + en.json), see import-i18n.spec.ts for the lock:
 *       import.unresolved.title        (section heading, {{count}})
 *       import.unresolved.download     ("Download (CSV)" button)
 *       import.unresolved.retry        ("Retry" button)
 *       import.unresolved.retrying     (busy label while the retry is pending)
 *       import.unresolved.column.row   / .file / .reason  (per-field labels)
 *       import.unresolved.empty        (optional — no unresolved records left)
 *
 * ────────────────────────────────────────────────────────────────────────
 * Mocking strategy (mirrors add-to-list-button.spec.tsx): mock the data hooks
 * `useImportRecords` + `useRetryImport` directly via `vi.mock` + `vi.hoisted`,
 * one level above the query-cache concerns already covered by
 * use-import.spec.tsx. UnresolvedRecordsList is an AUTONOMOUS component — its
 * only props are `{ jobId, unresolvedCount }`, so its tests never touch
 * QueryClient/fetch. Real i18n singleton is used (imported for side effects),
 * same convention as import-report.spec.tsx.
 *
 * DOWNLOAD (CSV) — testable approach:
 *   The click handler is NOT tested against a real browser download (no
 *   jsdom Blob/anchor/URL.createObjectURL dance). Instead the handler is split
 *   into two collaborators:
 *     1. `recordsToCsv(items)` — a PURE function (unit-tested in
 *        records-csv.spec.ts). It stays REAL here, so this test asserts that
 *        the exact CSV string produced from the currently-loaded records is
 *        what gets handed off to the download side effect.
 *     2. `downloadTextFile(...)` — a thin browser helper that owns the
 *        Blob + URL.createObjectURL + <a>.click side effect. It is MOCKED, so
 *        the click test only verifies the wiring (called once, receives the
 *        CSV content and a `.csv` filename), never the DOM side effect itself.
 *
 * NOTE FOR THE GREEN-PHASE DEVELOPER — required symbols/contracts:
 *
 *   // src/features/import/components/UnresolvedRecordsList.tsx
 *   export interface UnresolvedRecordsListProps {
 *     readonly jobId: string;
 *     readonly unresolvedCount: number;
 *   }
 *   export function UnresolvedRecordsList(props: UnresolvedRecordsListProps): JSX.Element | null
 *     - When `unresolvedCount <= 0` → render nothing (return null). The parent
 *       (ImportReport) already gates on `unresolvedRecords > 0`; this guard is
 *       defence-in-depth so the component is safe to mount unconditionally.
 *     - Otherwise: heading t('import.unresolved.title', { count: unresolvedCount }),
 *       an accessible list (role="list") of records from useImportRecords(jobId),
 *       and two actions: "Download (CSV)" and "Retry".
 *     - Records loading (useImportRecords isPending) → a spinner (role="status").
 *     - Records error (useImportRecords isError) → an ErrorBanner (role="alert").
 *     - "Download (CSV)" onClick → downloadTextFile('unresolved-records.csv',
 *        recordsToCsv(records), 'text/csv;charset=utf-8'). Disabled when there
 *        are no loaded records to export.
 *     - "Retry" onClick → useRetryImport().mutate(jobId). While the mutation
 *        isPending → the button is disabled + aria-busy and shows
 *        t('import.unresolved.retrying'). On success the parent/polling takes
 *        over (the re-queued job flips back to PROCESSING); this component does
 *        not need to do anything else.
 *
 *   // src/lib/browser/download-file.ts
 *   export function downloadTextFile(filename: string, content: string, mimeType?: string): void
 * ────────────────────────────────────────────────────────────────────────
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ImportRecord, ImportRecordListResponse } from '@arcatv/shared';

import i18n from '../../../src/i18n/index.js';
import { recordsToCsv } from '../../../src/features/import/lib/records-csv.js';

interface UseImportRecordsResult {
  readonly data: ImportRecordListResponse | undefined;
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly error: Error | null;
}

interface UseRetryImportResult {
  readonly mutate: (jobId: string) => void;
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly isSuccess: boolean;
}

interface ResolveVars {
  readonly jobId: string;
  readonly recordId: string;
}

interface UseResolveImportRecordResult {
  readonly mutate: (vars: ResolveVars) => void;
  readonly isPending: boolean;
  readonly variables?: ResolveVars;
}

const useImportRecordsMock = vi.hoisted(() =>
  vi.fn<(jobId: string | undefined, params?: { status?: string; afterId?: string }) => UseImportRecordsResult>(),
);
const useRetryImportMock = vi.hoisted(() => vi.fn<() => UseRetryImportResult>());
const useResolveImportRecordMock = vi.hoisted(() => vi.fn<() => UseResolveImportRecordResult>());
const downloadTextFileMock = vi.hoisted(() => vi.fn<(filename: string, content: string, mimeType?: string) => void>());

vi.mock('../../../src/features/import/hooks/use-import.js', () => ({
  useImportRecords: useImportRecordsMock,
  useRetryImport: useRetryImportMock,
  useResolveImportRecord: useResolveImportRecordMock,
}));

vi.mock('../../../src/lib/browser/download-file.js', () => ({
  downloadTextFile: downloadTextFileMock,
}));

// Imported after the mocks above so the component resolves the mocked hooks/helper.
import { UnresolvedRecordsList } from '../../../src/features/import/components/UnresolvedRecordsList.js';

const JOB_ID = '44444444-4444-4444-8444-444444444444';

const recordA: ImportRecord = {
  id: '66666666-6666-4666-8666-666666666666',
  rowNumber: 12,
  resolutionNote: 'No TMDB match for "Unknown Show"',
  fileTag: 'seen_episode',
  title: 'The Unknown Show',
  mediaType: 'show',
};

const recordB: ImportRecord = {
  id: '77777777-7777-4777-8777-777777777777',
  rowNumber: 34,
  resolutionNote: 'Ambiguous title',
  fileTag: 'follow',
  title: 'Ambiguous Movie',
  mediaType: 'movie',
};

const records: ImportRecord[] = [recordA, recordB];

function recordsPage(items: ImportRecord[]): ImportRecordListResponse {
  return { items, nextCursor: null };
}

function loadedRecordsState(items: ImportRecord[]): UseImportRecordsResult {
  return { data: recordsPage(items), isPending: false, isError: false, error: null };
}

function pendingRecordsState(): UseImportRecordsResult {
  return { data: undefined, isPending: true, isError: false, error: null };
}

function errorRecordsState(): UseImportRecordsResult {
  return { data: undefined, isPending: false, isError: true, error: new Error('boom') };
}

function idleRetry(mutate: (jobId: string) => void = vi.fn()): UseRetryImportResult {
  return { mutate, isPending: false, isError: false, isSuccess: false };
}

function idleResolve(mutate: (vars: ResolveVars) => void = vi.fn()): UseResolveImportRecordResult {
  return { mutate, isPending: false };
}

describe('UnresolvedRecordsList', () => {
  beforeEach(() => {
    useResolveImportRecordMock.mockReturnValue(idleResolve());
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should render nothing when unresolvedCount is 0', () => {
    useImportRecordsMock.mockReturnValue(loadedRecordsState([]));
    useRetryImportMock.mockReturnValue(idleRetry());

    const { container } = render(<UnresolvedRecordsList jobId={JOB_ID} unresolvedCount={0} />);

    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByRole('button', { name: i18n.t('import.unresolved.retry') })).not.toBeInTheDocument();
  });

  it('should render the section heading with the unresolved count', () => {
    useImportRecordsMock.mockReturnValue(loadedRecordsState(records));
    useRetryImportMock.mockReturnValue(idleRetry());

    render(<UnresolvedRecordsList jobId={JOB_ID} unresolvedCount={2} />);

    expect(screen.getByText(i18n.t('import.unresolved.title', { count: 2 }))).toBeInTheDocument();
  });

  it('should query the records for the given jobId', () => {
    useImportRecordsMock.mockReturnValue(loadedRecordsState(records));
    useRetryImportMock.mockReturnValue(idleRetry());

    render(<UnresolvedRecordsList jobId={JOB_ID} unresolvedCount={2} />);

    expect(useImportRecordsMock).toHaveBeenCalledWith(JOB_ID);
  });

  it('should render each record with its real title and failure reason inside an accessible list', () => {
    useImportRecordsMock.mockReturnValue(loadedRecordsState(records));
    useRetryImportMock.mockReturnValue(idleRetry());

    render(<UnresolvedRecordsList jobId={JOB_ID} unresolvedCount={2} />);

    const list = screen.getByRole('list');
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);

    expect(within(list).getByText('The Unknown Show')).toBeInTheDocument();
    expect(within(list).getByText('No TMDB match for "Unknown Show"')).toBeInTheDocument();
    expect(within(list).getByText('Ambiguous Movie')).toBeInTheDocument();
    expect(within(list).getByText('Ambiguous title')).toBeInTheDocument();
  });

  it('should offer a search-by-title link per record, targeting the right media type', () => {
    useImportRecordsMock.mockReturnValue(loadedRecordsState(records));
    useRetryImportMock.mockReturnValue(idleRetry());

    render(<UnresolvedRecordsList jobId={JOB_ID} unresolvedCount={2} />);

    const links = screen.getAllByRole('link', { name: i18n.t('import.unresolved.search') });
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveAttribute('href', expect.stringContaining('q=The+Unknown+Show'));
    expect(links[0]).toHaveAttribute('href', expect.stringContaining('type=show'));
    expect(links[1]).toHaveAttribute('href', expect.stringContaining('type=movie'));
  });

  it('should fall back to a placeholder title and omit the search link when no title is known', () => {
    const sparse: ImportRecord = {
      id: recordA.id,
      rowNumber: null,
      resolutionNote: null,
      fileTag: 'tracking',
      title: null,
      mediaType: null,
    };
    useImportRecordsMock.mockReturnValue(loadedRecordsState([sparse]));
    useRetryImportMock.mockReturnValue(idleRetry());

    render(<UnresolvedRecordsList jobId={JOB_ID} unresolvedCount={1} />);

    expect(within(screen.getByRole('list')).getByText(i18n.t('import.unresolved.unknownTitle'))).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: i18n.t('import.unresolved.search') })).not.toBeInTheDocument();
  });

  it('should show a spinner while the records query is pending', () => {
    useImportRecordsMock.mockReturnValue(pendingRecordsState());
    useRetryImportMock.mockReturnValue(idleRetry());

    render(<UnresolvedRecordsList jobId={JOB_ID} unresolvedCount={2} />);

    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('should render an ErrorBanner when the records query fails', () => {
    useImportRecordsMock.mockReturnValue(errorRecordsState());
    useRetryImportMock.mockReturnValue(idleRetry());

    render(<UnresolvedRecordsList jobId={JOB_ID} unresolvedCount={2} />);

    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  describe('Download (CSV)', () => {
    it('should render a "Download (CSV)" button', () => {
      useImportRecordsMock.mockReturnValue(loadedRecordsState(records));
      useRetryImportMock.mockReturnValue(idleRetry());

      render(<UnresolvedRecordsList jobId={JOB_ID} unresolvedCount={2} />);

      expect(screen.getByRole('button', { name: i18n.t('import.unresolved.download') })).toBeInTheDocument();
    });

    it('should hand the CSV of the loaded records to downloadTextFile with a .csv filename on click', async () => {
      useImportRecordsMock.mockReturnValue(loadedRecordsState(records));
      useRetryImportMock.mockReturnValue(idleRetry());
      const user = userEvent.setup();

      render(<UnresolvedRecordsList jobId={JOB_ID} unresolvedCount={2} />);

      await user.click(screen.getByRole('button', { name: i18n.t('import.unresolved.download') }));

      expect(downloadTextFileMock).toHaveBeenCalledTimes(1);
      const args = downloadTextFileMock.mock.calls[0]!;
      // The exact CSV (built by the REAL recordsToCsv) must be one of the args.
      expect(args).toContain(recordsToCsv(records));
      // A `.csv` filename must be passed as well.
      expect(args.some((arg) => typeof arg === 'string' && arg.endsWith('.csv'))).toBe(true);
    });

    it('should not trigger a download when there are no loaded records to export', async () => {
      useImportRecordsMock.mockReturnValue(loadedRecordsState([]));
      useRetryImportMock.mockReturnValue(idleRetry());
      const user = userEvent.setup();

      render(<UnresolvedRecordsList jobId={JOB_ID} unresolvedCount={2} />);

      const downloadButton = screen.getByRole('button', { name: i18n.t('import.unresolved.download') });
      expect(downloadButton).toBeDisabled();

      await user.click(downloadButton);
      expect(downloadTextFileMock).not.toHaveBeenCalled();
    });
  });

  describe('Retry', () => {
    it('should call the retry mutation with the jobId when the Retry button is clicked', async () => {
      const mutate = vi.fn();
      useImportRecordsMock.mockReturnValue(loadedRecordsState(records));
      useRetryImportMock.mockReturnValue(idleRetry(mutate));
      const user = userEvent.setup();

      render(<UnresolvedRecordsList jobId={JOB_ID} unresolvedCount={2} />);

      await user.click(screen.getByRole('button', { name: i18n.t('import.unresolved.retry') }));

      expect(mutate).toHaveBeenCalledWith(JOB_ID);
    });

    it('should show the Retry button as busy (aria-busy, disabled) while the retry is pending', () => {
      useImportRecordsMock.mockReturnValue(loadedRecordsState(records));
      useRetryImportMock.mockReturnValue({ mutate: vi.fn(), isPending: true, isError: false, isSuccess: false });

      render(<UnresolvedRecordsList jobId={JOB_ID} unresolvedCount={2} />);

      const retryButton = screen.getByRole('button', { name: i18n.t('import.unresolved.retrying') });
      expect(retryButton).toHaveAttribute('aria-busy', 'true');
      expect(retryButton).toBeDisabled();
    });

    it('should keep the download and retry actions available after a records refetch resolves', async () => {
      useImportRecordsMock.mockReturnValue(loadedRecordsState(records));
      useRetryImportMock.mockReturnValue(idleRetry());

      render(<UnresolvedRecordsList jobId={JOB_ID} unresolvedCount={2} />);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: i18n.t('import.unresolved.download') })).toBeEnabled();
        expect(screen.getByRole('button', { name: i18n.t('import.unresolved.retry') })).toBeEnabled();
      });
    });
  });

  describe('Mark as resolved', () => {
    it('renders a "mark as resolved" button per record', () => {
      useImportRecordsMock.mockReturnValue(loadedRecordsState(records));
      useRetryImportMock.mockReturnValue(idleRetry());

      render(<UnresolvedRecordsList jobId={JOB_ID} unresolvedCount={2} />);

      expect(screen.getAllByRole('button', { name: i18n.t('import.unresolved.markResolved') })).toHaveLength(2);
    });

    it('calls the resolve mutation with the jobId and the record id when clicked', async () => {
      const mutate = vi.fn();
      useImportRecordsMock.mockReturnValue(loadedRecordsState(records));
      useRetryImportMock.mockReturnValue(idleRetry());
      useResolveImportRecordMock.mockReturnValue(idleResolve(mutate));
      const user = userEvent.setup();

      render(<UnresolvedRecordsList jobId={JOB_ID} unresolvedCount={2} />);

      await user.click(screen.getAllByRole('button', { name: i18n.t('import.unresolved.markResolved') })[0]!);

      expect(mutate).toHaveBeenCalledWith({ jobId: JOB_ID, recordId: recordA.id });
    });

    it('disables only the row currently being resolved', () => {
      useImportRecordsMock.mockReturnValue(loadedRecordsState(records));
      useRetryImportMock.mockReturnValue(idleRetry());
      useResolveImportRecordMock.mockReturnValue({
        mutate: vi.fn(),
        isPending: true,
        variables: { jobId: JOB_ID, recordId: recordA.id },
      });

      render(<UnresolvedRecordsList jobId={JOB_ID} unresolvedCount={2} />);

      const buttons = screen.getAllByRole('button', { name: i18n.t('import.unresolved.markResolved') });
      expect(buttons[0]).toBeDisabled();
      expect(buttons[1]).toBeEnabled();
    });
  });
});
