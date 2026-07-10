/**
 * RED phase — M1 import, tranche T-g.2 (Module M1, front — constantes).
 *
 * Production code under test does not exist yet:
 *   - src/features/import/import.constants.ts
 *
 * ────────────────────────────────────────────────────────────────────────
 * NOTE FOR THE GREEN-PHASE DEVELOPER — symbols these tests require
 * (src/features/import/import.constants.ts):
 *
 *   export const MAX_IMPORT_FILE_SIZE_BYTES = 50 * 1024 * 1024;
 *     // NOTE: this is a *mirror* of the backend's authoritative limit in
 *     // apps/api/src/import/interface/import-limits.constants.ts. Keep the
 *     // two in sync; the API stays the source of truth (it enforces the 413),
 *     // this front copy only lets the UI reject oversize files early and show
 *     // a friendly message before wasting an upload round-trip.
 *
 *   export const IMPORT_POLL_INTERVAL_MS = 1500;
 *     // Polling cadence used by useImportJob()'s refetchInterval while a job
 *     // is still active (see tests/features/import/use-import.spec.tsx).
 *
 *   export function isImportTerminal(status: ImportStatus): boolean;
 *     // true  for COMPLETED, COMPLETED_WITH_ERRORS, FAILED
 *     // false for PENDING, PROCESSING
 *
 *   export const ZIP_EXTENSION_PATTERN: RegExp;
 *     // matches a filename ending in ".zip" case-insensitively, and ONLY a
 *     // real .zip extension (not ".rar", not a doubled ".zip.exe"). A
 *     // suggested shape: /\.zip$/i
 * ────────────────────────────────────────────────────────────────────────
 */
import { describe, expect, it } from 'vitest';

import type { ImportStatus } from '@bingelog/shared';

import {
  IMPORT_POLL_INTERVAL_MS,
  MAX_IMPORT_FILE_SIZE_BYTES,
  ZIP_EXTENSION_PATTERN,
  isImportTerminal,
} from '../../../src/features/import/import.constants.js';

describe('import.constants', () => {
  describe('MAX_IMPORT_FILE_SIZE_BYTES', () => {
    it('should be 50 MiB, mirroring the backend import-limits.constants.ts', () => {
      expect(MAX_IMPORT_FILE_SIZE_BYTES).toBe(50 * 1024 * 1024);
    });
  });

  describe('IMPORT_POLL_INTERVAL_MS', () => {
    it('should be 1500ms', () => {
      expect(IMPORT_POLL_INTERVAL_MS).toBe(1500);
    });
  });

  describe('isImportTerminal', () => {
    it('should return true for terminal statuses', () => {
      const terminal: readonly ImportStatus[] = ['COMPLETED', 'COMPLETED_WITH_ERRORS', 'FAILED'];
      for (const status of terminal) {
        expect(isImportTerminal(status)).toBe(true);
      }
    });

    it('should return false for active (non-terminal) statuses', () => {
      const active: readonly ImportStatus[] = ['PENDING', 'PROCESSING'];
      for (const status of active) {
        expect(isImportTerminal(status)).toBe(false);
      }
    });
  });

  describe('ZIP_EXTENSION_PATTERN', () => {
    it('should match a .zip filename', () => {
      expect(ZIP_EXTENSION_PATTERN.test('tvtime-export.zip')).toBe(true);
    });

    it('should match .zip case-insensitively', () => {
      expect(ZIP_EXTENSION_PATTERN.test('EXPORT.ZIP')).toBe(true);
      expect(ZIP_EXTENSION_PATTERN.test('export.Zip')).toBe(true);
    });

    it('should NOT match a .rar filename', () => {
      expect(ZIP_EXTENSION_PATTERN.test('archive.rar')).toBe(false);
    });

    it('should NOT match a doubled/disguised extension like .zip.exe', () => {
      expect(ZIP_EXTENSION_PATTERN.test('payload.zip.exe')).toBe(false);
    });

    it('should NOT match a name that merely contains "zip" without the extension', () => {
      expect(ZIP_EXTENSION_PATTERN.test('zipped-notes.txt')).toBe(false);
    });
  });
});
