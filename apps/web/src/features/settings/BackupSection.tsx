import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type ChangeEvent, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '../../components/ui/Button.js';
import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { exportAccountData } from '../../lib/api/endpoints/account-export.api.js';
import { exportBackup, importBackup, isBackupAvailable } from '../../lib/api/endpoints/backup.storage.js';
import { downloadTextFile } from '../../lib/browser/download-file.js';

/** ISO date (YYYY-MM-DD) for a stable, sortable backup filename. */
function todayStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Export / restore the on-device library as an ArcaTV `.json` backup. Reusable
 * on the Settings page and the welcome page. Settings also lets local-first
 * accounts export the personal data ArcaTV stores on the server.
 */
export function BackupSection({ showServerExport = false }: { showServerExport?: boolean } = {}): JSX.Element {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cloudExporting, setCloudExporting] = useState(false);

  const available = isBackupAvailable();

  async function handleCloudExport(): Promise<void> {
    setError(null);
    setStatus(null);
    setCloudExporting(true);
    try {
      const data = await exportAccountData();
      downloadTextFile(`arcatv-export-${todayStamp()}.json`, JSON.stringify(data, null, 2), 'application/json');
      setStatus(t('settings.backup.cloudExportSuccess'));
    } catch {
      setError(t('settings.backup.cloudExportError'));
    } finally {
      setCloudExporting(false);
    }
  }

  function handleExport(): void {
    setError(null);
    setStatus(null);
    const backup = exportBackup();
    downloadTextFile(`arcatv-backup-${todayStamp()}.json`, JSON.stringify(backup, null, 2), 'application/json');
  }

  async function handleImportFile(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    setError(null);
    setStatus(null);
    const file = event.target.files?.[0];
    event.target.value = ''; // allow re-selecting the same file
    if (file === undefined) return;

    try {
      const parsed: unknown = JSON.parse(await file.text());
      const result = importBackup(parsed);
      await queryClient.invalidateQueries();
      setStatus(t('settings.backup.importSuccess', { count: result.total }));
    } catch {
      setError(t('settings.backup.importError'));
    }
  }

  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900/40 p-4">
      <h2 className="mb-1 font-semibold text-slate-100">{t('settings.backup.title')}</h2>
      {available ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-slate-400">{t('settings.backup.localBody')}</p>
          <ErrorBanner message={error ?? undefined} />
          {status !== null && (
            <p role="status" className="text-sm text-emerald-400">
              {status}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={handleExport}>
              {t('settings.backup.exportButton')}
            </Button>
            <Button type="button" onClick={() => fileInputRef.current?.click()}>
              {t('settings.backup.importButton')}
            </Button>
            {showServerExport && <Button type="button" disabled={cloudExporting} onClick={() => void handleCloudExport()}>
              {t(cloudExporting ? 'settings.backup.cloudExporting' : 'settings.backup.cloudExportButton')}
            </Button>}
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              aria-label={t('settings.backup.importButton')}
              onChange={(event) => void handleImportFile(event)}
            />
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-slate-400">{t('settings.backup.cloudNote')}</p>
          <ErrorBanner message={error ?? undefined} />
          {status !== null && (
            <p role="status" className="text-sm text-emerald-400">
              {status}
            </p>
          )}
          <div>
            <Button type="button" disabled={cloudExporting} onClick={() => void handleCloudExport()}>
              {cloudExporting ? t('settings.backup.cloudExporting') : t('settings.backup.cloudExportButton')}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
