/**
 * Backup facade. Data backup only applies to the Local-First strategy: a free
 * user's library lives solely in this browser, so the export IS their safety
 * net. Cloud accounts are already persisted (and synced) server-side, so the
 * on-device backup is offered only in local mode; the UI shows a note otherwise.
 */
import { storageModeStore } from '../../storage/storage-mode.js';
import { exportLocalBackup, importLocalBackup, type ArcatvBackup, type RestoreResult } from '../../storage/local/backup-local.js';

const ANONYMOUS_USER_ID = 'anonymous';

function currentUserId(): string {
  return storageModeStore.get().userId ?? ANONYMOUS_USER_ID;
}

/** True when on-device backup/restore is meaningful (local-first accounts). */
export function isBackupAvailable(): boolean {
  return storageModeStore.get().mode === 'local';
}

export function exportBackup(now: string = new Date().toISOString()): ArcatvBackup {
  return exportLocalBackup(currentUserId(), now);
}

export function importBackup(data: unknown): RestoreResult {
  return importLocalBackup(currentUserId(), data);
}
