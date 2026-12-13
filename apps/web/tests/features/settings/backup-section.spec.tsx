/**
 * BackupSection — export/restore UI. The backup facade and the download helper
 * are mocked; asserts the wiring and the cloud-vs-local gate.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { JSX, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const backupMocks = vi.hoisted(() => ({
  isBackupAvailable: vi.fn(() => true),
  exportBackup: vi.fn(() => ({ format: 'arcatv-backup', version: 1, exportedAt: 'now', stores: {} })),
  importBackup: vi.fn(() => ({ added: {}, total: 3 })),
}));
const downloadMock = vi.hoisted(() => vi.fn<(filename: string, content: string, mime?: string) => void>());
const exportAccountDataMock = vi.hoisted(() => vi.fn(() => Promise.resolve({ account: { id: 'u1' } })));

vi.mock('../../../src/lib/api/endpoints/backup.storage.js', () => backupMocks);
vi.mock('../../../src/lib/browser/download-file.js', () => ({ downloadTextFile: downloadMock }));
vi.mock('../../../src/lib/api/endpoints/account-export.api.js', () => ({ exportAccountData: exportAccountDataMock }));

import i18n from '../../../src/i18n/index.js';
import { BackupSection } from '../../../src/features/settings/BackupSection.js';

function wrap(node: ReactNode): JSX.Element {
  return <QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>;
}

describe('BackupSection', () => {
  afterEach(() => {
    vi.clearAllMocks();
    backupMocks.isBackupAvailable.mockReturnValue(true);
  });

  it('downloads a .json backup on export (local mode)', async () => {
    const user = userEvent.setup();
    render(wrap(<BackupSection />));

    await user.click(screen.getByRole('button', { name: i18n.t('settings.backup.exportButton') }));

    expect(backupMocks.exportBackup).toHaveBeenCalledTimes(1);
    expect(downloadMock).toHaveBeenCalledTimes(1);
    const [filename, , mime] = downloadMock.mock.calls[0]!;
    expect(filename).toMatch(/^arcatv-backup-.*\.json$/);
    expect(mime).toBe('application/json');
  });

  it('shows the cloud note + a cloud export button (no local restore) for cloud accounts', () => {
    backupMocks.isBackupAvailable.mockReturnValue(false);
    render(wrap(<BackupSection />));

    expect(screen.getByText(i18n.t('settings.backup.cloudNote'))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: i18n.t('settings.backup.cloudExportButton') })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: i18n.t('settings.backup.importButton') })).not.toBeInTheDocument();
  });

  it('downloads the GDPR export JSON on cloud export', async () => {
    backupMocks.isBackupAvailable.mockReturnValue(false);
    const user = userEvent.setup();
    render(wrap(<BackupSection />));

    await user.click(screen.getByRole('button', { name: i18n.t('settings.backup.cloudExportButton') }));

    expect(exportAccountDataMock).toHaveBeenCalledTimes(1);
    expect(downloadMock).toHaveBeenCalledTimes(1);
    const [filename, , mime] = downloadMock.mock.calls[0]!;
    expect(filename).toMatch(/^arcatv-export-.*\.json$/);
    expect(mime).toBe('application/json');
  });
});
