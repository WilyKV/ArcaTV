/**
 * RED phase — M1 import, tranche T-g.6 (page /import).
 *
 * Production code under test does not exist yet:
 *   - src/features/import/ImportPage.tsx
 *   - all the feature components it composes (ImportUploadForm,
 *     ImportProgress, ImportReport, StatusBadge, ProgressBar) — those have
 *     their own isolated specs; here they are used REAL (only the hooks are
 *     mocked), mirroring favorites-page.spec.tsx / library-page.spec.tsx.
 *   - the `import.*` and `nav.import` i18n keys (see import-i18n.spec.ts for
 *     the full fr/en symmetry lock).
 *
 * Mocking strategy: mock `../hooks/use-import.js` (all three hooks) directly,
 * one level above the network/query-cache concerns already covered by
 * tests/features/import/use-import.spec.tsx. Same "page-local memory router"
 * convention as favorites-page.spec.tsx.
 *
 * ────────────────────────────────────────────────────────────────────────
 * NOTE FOR THE GREEN-PHASE DEVELOPER — expected ImportPage orchestration:
 *
 *   const jobsQuery   = useImportJobs();                       // list
 *   const jobs        = jobsQuery.data ?? [];
 *   const sorted      = [...jobs].sort(byCreatedAtDesc);       // client-side
 *   const mostRecent  = sorted[0];
 *   const [selectedJobId, setSelectedJobId] = useState<string|undefined>();
 *   const currentJobId = selectedJobId ?? mostRecent?.id;
 *   const jobQuery    = useImportJob(currentJobId);            // polls
 *   const currentJob  = jobQuery.data ?? mostRecent;
 *   const isActive    = currentJob !== undefined && !isImportTerminal(currentJob.status);
 *   const upload      = useUploadImport();
 *
 *   function handleUpload(file: File): void {
 *     upload.mutate(file, { onSuccess: (job) => setSelectedJobId(job.id) });
 *   }
 *
 * Render:
 *   - <h1>{t('import.title')}</h1>
 *   - factual intro paragraph t('import.intro') — the ONLY place "TV Time"
 *     is allowed to appear in the UI.
 *   - <ImportUploadForm onUpload={handleUpload}
 *        isUploading={upload.isPending} disabled={isActive} />
 *   - when isActive: show t('import.uploadDisabledActive') + <ImportProgress
 *        job={currentJob} />.
 *   - when currentJob terminal: <ImportReport job={currentJob} />.
 *   - when upload.isError: <ErrorBanner message={t('errors.generic')} />.
 *   - history section: heading t('import.history.title') + the `sorted` jobs
 *     (each row shows job.fileName + <StatusBadge/>). When jobs is empty,
 *     render an <EmptyState title={t('import.empty')} /> instead.
 *
 * NOTE — the page consumes only these fields of each hook result, so the
 * mocks below only provide those (page reads jobsQuery.data, jobQuery.data,
 * upload.mutate / upload.isPending / upload.isError). `mutate` is invoked as
 * `mutate(file, { onSuccess })`; the success test drives the id switch by
 * having the mock call the passed onSuccess synchronously.
 * ────────────────────────────────────────────────────────────────────────
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { JSX } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ImportJobListResponse, ImportJobResponse } from '@arcatv/shared';

import i18n from '../../../src/i18n/index.js';

interface JobsResult {
  readonly data: ImportJobListResponse | undefined;
  readonly isPending: boolean;
  readonly isError: boolean;
}

interface JobResult {
  readonly data: ImportJobResponse | undefined;
  readonly isPending: boolean;
  readonly isError: boolean;
}

interface UploadResult {
  readonly mutate: (file: File, opts?: { onSuccess?: (job: ImportJobResponse) => void }) => void;
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly error: Error | null;
}

const useImportJobsMock = vi.hoisted(() => vi.fn<() => JobsResult>());
const useImportJobMock = vi.hoisted(() => vi.fn<(id: string | undefined) => JobResult>());
const useUploadImportMock = vi.hoisted(() => vi.fn<() => UploadResult>());
// Feature B: ImportReport now mounts UnresolvedRecordsList (for
// COMPLETED_WITH_ERRORS jobs), which consumes these two hooks from the same
// module. They are stubbed with inert defaults so this page-level suite keeps
// exercising ImportReport's own output without wiring the records section.
const useImportRecordsMock = vi.hoisted(() =>
  vi.fn(() => ({ data: { items: [], nextCursor: null }, isPending: false, isError: false, error: null })),
);
const useRetryImportMock = vi.hoisted(() =>
  vi.fn(() => ({ mutate: vi.fn(), isPending: false, isError: false, isSuccess: false })),
);
const useResolveImportRecordMock = vi.hoisted(() =>
  vi.fn(() => ({ mutate: vi.fn(), isPending: false, variables: undefined })),
);

vi.mock('../../../src/features/import/hooks/use-import.js', () => ({
  useImportJobs: useImportJobsMock,
  useImportJob: useImportJobMock,
  useUploadImport: useUploadImportMock,
  useImportRecords: useImportRecordsMock,
  useRetryImport: useRetryImportMock,
  useResolveImportRecord: useResolveImportRecordMock,
}));

// Imported after the mock above so ImportPage resolves the mocked hooks.
import { ImportPage } from '../../../src/features/import/ImportPage.js';

function createTestRouter(): ReturnType<typeof createRouter> {
  const rootRoute = createRootRoute({ component: (): JSX.Element => <Outlet /> });
  const importRoute = createRoute({ getParentRoute: () => rootRoute, path: '/import', component: ImportPage });
  const routeTree = rootRoute.addChildren([importRoute]);
  const history = createMemoryHistory({ initialEntries: ['/import'] });
  return createRouter({ routeTree, history });
}

function renderImportPage(): ReturnType<typeof createTestRouter> {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createTestRouter();
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

function makeJob(overrides: Partial<ImportJobResponse> = {}): ImportJobResponse {
  return {
    id: '33333333-3333-4333-8333-333333333333',
    status: 'COMPLETED',
    sourceFormat: 'tvtime-gdpr',
    fileName: 'tvtime-export.zip',
    totalRecords: 120,
    processedRecords: 120,
    unresolvedRecords: 0,
    startedAt: new Date().toISOString(),
    completedAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

function jobs(data: ImportJobResponse[] | undefined): JobsResult {
  return { data, isPending: false, isError: false };
}

function job(data: ImportJobResponse | undefined): JobResult {
  return { data, isPending: false, isError: false };
}

function idleUpload(): UploadResult {
  return { mutate: vi.fn(), isPending: false, isError: false, error: null };
}

describe('ImportPage', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should render the title and the factual TV Time intro when there is no job history', async () => {
    useImportJobsMock.mockReturnValue(jobs([]));
    useImportJobMock.mockReturnValue(job(undefined));
    useUploadImportMock.mockReturnValue(idleUpload());

    renderImportPage();

    expect(await screen.findByText(i18n.t('import.title'))).toBeInTheDocument();
    expect(screen.getByText(i18n.t('import.intro'))).toBeInTheDocument();
  });

  it('should render the upload form and an empty-state when there is no job history', async () => {
    useImportJobsMock.mockReturnValue(jobs([]));
    useImportJobMock.mockReturnValue(job(undefined));
    useUploadImportMock.mockReturnValue(idleUpload());

    renderImportPage();

    expect(await screen.findByRole('button', { name: i18n.t('import.upload') })).toBeInTheDocument();
    expect(screen.getByText(i18n.t('import.empty'))).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('should render the progress and disable the upload form while a job is active', async () => {
    const active = makeJob({ status: 'PROCESSING', totalRecords: 120, processedRecords: 40, completedAt: null });
    useImportJobsMock.mockReturnValue(jobs([active]));
    useImportJobMock.mockReturnValue(job(active));
    useUploadImportMock.mockReturnValue(idleUpload());

    renderImportPage();

    expect(await screen.findByRole('progressbar')).toBeInTheDocument();
    expect(screen.getByText(i18n.t('import.uploadDisabledActive'))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: i18n.t('import.upload') })).toBeDisabled();
  });

  it('should render the report when the current job is terminal', async () => {
    const withErrors = makeJob({ status: 'COMPLETED_WITH_ERRORS', unresolvedRecords: 3, processedRecords: 117 });
    useImportJobsMock.mockReturnValue(jobs([withErrors]));
    useImportJobMock.mockReturnValue(job(withErrors));
    useUploadImportMock.mockReturnValue(idleUpload());

    renderImportPage();

    expect(await screen.findByText(i18n.t('import.report.withErrors'))).toBeInTheDocument();
    expect(screen.getByText(i18n.t('import.report.unresolved', { count: 3 }))).toBeInTheDocument();
  });

  it('should list the job history sorted by createdAt descending', async () => {
    const older = makeJob({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', fileName: 'older-export.zip', createdAt: '2026-01-01T00:00:00.000Z' });
    const newer = makeJob({ id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', fileName: 'newer-export.zip', createdAt: '2026-06-01T00:00:00.000Z' });
    // Deliberately unsorted input — the page must sort client-side.
    useImportJobsMock.mockReturnValue(jobs([older, newer]));
    useImportJobMock.mockReturnValue(job(newer));
    useUploadImportMock.mockReturnValue(idleUpload());

    renderImportPage();

    await screen.findByText(i18n.t('import.history.title'));
    const body = document.body.textContent ?? '';
    expect(body.indexOf('newer-export.zip')).toBeGreaterThanOrEqual(0);
    expect(body.indexOf('newer-export.zip')).toBeLessThan(body.indexOf('older-export.zip'));
  });

  it('should render an ErrorBanner when the upload mutation errors', async () => {
    useImportJobsMock.mockReturnValue(jobs([]));
    useImportJobMock.mockReturnValue(job(undefined));
    useUploadImportMock.mockReturnValue({ mutate: vi.fn(), isPending: false, isError: true, error: new Error('boom') });

    renderImportPage();

    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('should call the upload mutation with the selected file on submit', async () => {
    const user = userEvent.setup();
    const mutate = vi.fn();
    useImportJobsMock.mockReturnValue(jobs([]));
    useImportJobMock.mockReturnValue(job(undefined));
    useUploadImportMock.mockReturnValue({ mutate, isPending: false, isError: false, error: null });

    renderImportPage();

    const input = await screen.findByLabelText(i18n.t('import.selectFile'));
    const file = new File(['PK fake zip'], 'tvtime-export.zip', { type: 'application/zip' });
    await user.upload(input, file);
    await user.click(screen.getByRole('button', { name: i18n.t('import.upload') }));

    await waitFor(() => expect(mutate).toHaveBeenCalledTimes(1));
    expect(mutate.mock.calls[0]?.[0]).toBe(file);
  });

  /**
   * ──────────────────────────────────────────────────────────────────────
   * M1 — Historique live: refresh the jobs list when the tracked job reaches
   * a TERMINAL status.
   *
   * TARGET BEHAVIOUR: `useImportJob` polls the tracked job. The moment its
   * status flips to COMPLETED / COMPLETED_WITH_ERRORS / FAILED, the page must
   * invalidate the `['import','jobs']` query so the "Historique" section shows
   * the final status instead of staying frozen on PENDING/PROCESSING until a
   * manual refresh.
   *
   * NOTE FOR THE GREEN-PHASE DEVELOPER — expected implementation:
   *   Add a GUARDED effect to ImportPage:
   *
   *     const queryClient = useQueryClient();
   *     const currentStatus = currentJob?.status;
   *     useEffect(() => {
   *       if (currentStatus !== undefined && isImportTerminal(currentStatus)) {
   *         void queryClient.invalidateQueries({ queryKey: ['import', 'jobs'] });
   *       }
   *     }, [currentStatus, queryClient]);
   *
   *   - The dependency is the STATUS (a primitive), so the effect only re-runs
   *     on a real status change — it must NOT loop / fire on every render.
   *   - It fires once on the PROCESSING→terminal transition. Re-rendering while
   *     the status stays terminal must NOT invalidate again (dep unchanged).
   *   - invalidateQueries is idempotent, so this is StrictMode-safe even if it
   *     also fires once when the page mounts on an already-terminal job.
   *
   * TESTABILITY: this test renders <ImportPage /> DIRECTLY under a
   * QueryClientProvider we own (not via the router harness), so we can (a) spy
   * on OUR queryClient.invalidateQueries — ImportPage must reach it through
   * `useQueryClient()` — and (b) drive the status transition with a plain RTL
   * `rerender` after swapping the useImportJob mock's return value.
   * ──────────────────────────────────────────────────────────────────────
   */
  describe('live history refresh on terminal transition (M1)', () => {
    function renderDirect(queryClient: QueryClient): ReturnType<typeof render> {
      return render(
        <QueryClientProvider client={queryClient}>
          <ImportPage />
        </QueryClientProvider>,
      );
    }

    it('should invalidate the jobs list when the tracked job becomes terminal', async () => {
      const active = makeJob({ status: 'PROCESSING', totalRecords: 120, processedRecords: 60, completedAt: null });
      useImportJobsMock.mockReturnValue(jobs([active]));
      useImportJobMock.mockReturnValue(job(active));
      useUploadImportMock.mockReturnValue(idleUpload());

      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      const { rerender } = renderDirect(queryClient);

      // Still active: the terminal effect must not have refreshed the list yet.
      await screen.findByRole('progressbar');
      expect(invalidateSpy).not.toHaveBeenCalledWith({ queryKey: ['import', 'jobs'] });

      // Poll returns a terminal snapshot of the SAME job; the list is still
      // stale (shows the PROCESSING job) until the effect refreshes it.
      const done = job({ ...active, status: 'COMPLETED', processedRecords: 120, completedAt: new Date().toISOString() });
      useImportJobMock.mockReturnValue(done);

      rerender(
        <QueryClientProvider client={queryClient}>
          <ImportPage />
        </QueryClientProvider>,
      );

      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['import', 'jobs'] });
    });

    it('should NOT re-invalidate the jobs list while the status stays terminal (no loop)', async () => {
      const terminal = makeJob({ status: 'COMPLETED', totalRecords: 120, processedRecords: 120 });
      useImportJobsMock.mockReturnValue(jobs([terminal]));
      useImportJobMock.mockReturnValue(job(terminal));
      useUploadImportMock.mockReturnValue(idleUpload());

      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      const { rerender } = renderDirect(queryClient);
      await screen.findByText(i18n.t('import.report.success'));

      // At most one invalidation for the already-terminal mount.
      invalidateSpy.mockClear();

      // A re-render with the SAME terminal status must not fire again.
      rerender(
        <QueryClientProvider client={queryClient}>
          <ImportPage />
        </QueryClientProvider>,
      );

      expect(invalidateSpy).not.toHaveBeenCalledWith({ queryKey: ['import', 'jobs'] });
    });
  });

  it('should switch the current job to the newly uploaded job id on upload success', async () => {
    const user = userEvent.setup();
    const newJob = makeJob({ id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', status: 'PENDING', totalRecords: null, processedRecords: 0, completedAt: null });
    const mutate = vi.fn((_file: File, opts?: { onSuccess?: (job: ImportJobResponse) => void }) => {
      opts?.onSuccess?.(newJob);
    });
    useImportJobsMock.mockReturnValue(jobs([]));
    useImportJobMock.mockReturnValue(job(undefined));
    useUploadImportMock.mockReturnValue({ mutate, isPending: false, isError: false, error: null });

    renderImportPage();

    const input = await screen.findByLabelText(i18n.t('import.selectFile'));
    await user.upload(input, new File(['PK'], 'tvtime-export.zip', { type: 'application/zip' }));
    await user.click(screen.getByRole('button', { name: i18n.t('import.upload') }));

    // selectedJobId flips to newJob.id => useImportJob is re-called with it.
    await waitFor(() => expect(useImportJobMock).toHaveBeenCalledWith(newJob.id));
  });
});
