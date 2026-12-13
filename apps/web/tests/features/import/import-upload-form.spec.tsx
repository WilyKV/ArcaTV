/**
 * RED phase — M1 import, tranche T-g.5 (feature UI — ImportUploadForm).
 *
 * Production code under test does not exist yet:
 *   - src/features/import/components/ImportUploadForm.tsx
 *   - i18n keys (BOTH fr.json + en.json):
 *       import.selectFile  — accessible label of the file <input>
 *       import.upload      — submit button label
 *       import.errors.invalidType   — non-.zip rejection message
 *       import.errors.fileTooLarge  — oversize rejection, {{maxMb}} interp.
 *
 * ────────────────────────────────────────────────────────────────────────
 * NOTE FOR THE GREEN-PHASE DEVELOPER — required symbol/contract
 * (src/features/import/components/ImportUploadForm.tsx):
 *
 *   export interface ImportUploadFormProps {
 *     readonly onUpload: (file: File) => void;
 *     readonly isUploading: boolean;
 *     readonly disabled?: boolean;
 *   }
 *   export function ImportUploadForm(props: ImportUploadFormProps): JSX.Element
 *
 * Contract asserted below:
 *   - A file <input type="file" accept=".zip"> whose ACCESSIBLE NAME is
 *     t('import.selectFile') (associate a <label htmlFor> or aria-label so
 *     getByLabelText resolves it).
 *   - A submit <Button> whose accessible name is t('import.upload'). Reuse
 *     the existing src/components/ui/Button.tsx so `isUploading` maps to
 *     Button's `isLoading` (=> aria-busy="true" + disabled).
 *   - Client-side validation runs ON SUBMIT (click), NOT on file change:
 *       * name not matching ZIP_EXTENSION_PATTERN  -> render
 *         t('import.errors.invalidType') in a role="alert", DO NOT call
 *         onUpload.
 *       * size > MAX_IMPORT_FILE_SIZE_BYTES -> render
 *         t('import.errors.fileTooLarge', { maxMb }) in a role="alert",
 *         DO NOT call onUpload.  maxMb = MAX_IMPORT_FILE_SIZE_BYTES /
 *         (1024*1024) = 50.
 *       * valid .zip within the limit -> call onUpload(file) exactly once.
 *   - `disabled` disables BOTH the file input and the submit button (used by
 *     the page while an import job is still active).
 *
 * NOTE — simulating a File's size. `new File([...], name)` derives its size
 * from the blob parts, so to test the oversize branch without allocating
 * 50 MB we override the read-only `size` getter:
 *     const f = new File(['x'], 'big.zip', { type: 'application/zip' });
 *     Object.defineProperty(f, 'size', { value: MAX_IMPORT_FILE_SIZE_BYTES + 1 });
 * `userEvent.upload(input, f)` then exposes it through input.files.
 * ────────────────────────────────────────────────────────────────────────
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import i18n from '../../../src/i18n/index.js';
import { MAX_IMPORT_FILE_SIZE_BYTES } from '../../../src/features/import/import.constants.js';
import { ImportUploadForm } from '../../../src/features/import/components/ImportUploadForm.js';

const MAX_MB = MAX_IMPORT_FILE_SIZE_BYTES / (1024 * 1024);

function zipFile(name = 'tvtime-export.zip'): File {
  return new File(['PK fake zip'], name, { type: 'application/zip' });
}

function oversizeZip(): File {
  const file = new File(['x'], 'huge.zip', { type: 'application/zip' });
  Object.defineProperty(file, 'size', { value: MAX_IMPORT_FILE_SIZE_BYTES + 1 });
  return file;
}

function fileInput(): HTMLElement {
  return screen.getByLabelText(i18n.t('import.selectFile'));
}

function submitButton(): HTMLElement {
  return screen.getByRole('button', { name: i18n.t('import.upload') });
}

describe('ImportUploadForm', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should render a file input that only accepts .zip files', () => {
    render(<ImportUploadForm onUpload={vi.fn()} isUploading={false} />);

    expect(fileInput()).toHaveAttribute('type', 'file');
    expect(fileInput()).toHaveAttribute('accept', '.zip');
  });

  it('should call onUpload with the selected file when a valid .zip is submitted', async () => {
    const user = userEvent.setup();
    const onUpload = vi.fn();
    render(<ImportUploadForm onUpload={onUpload} isUploading={false} />);

    const file = zipFile();
    await user.upload(fileInput(), file);
    await user.click(submitButton());

    expect(onUpload).toHaveBeenCalledTimes(1);
    expect(onUpload).toHaveBeenCalledWith(file);
  });

  it('should reject a non-.zip file with an i18n error and not call onUpload', async () => {
    const user = userEvent.setup();
    const onUpload = vi.fn();
    render(<ImportUploadForm onUpload={onUpload} isUploading={false} />);

    await user.upload(fileInput(), new File(['hi'], 'notes.txt', { type: 'text/plain' }));
    await user.click(submitButton());

    expect(screen.getByRole('alert')).toHaveTextContent(i18n.t('import.errors.invalidType'));
    expect(onUpload).not.toHaveBeenCalled();
  });

  it('should reject a file larger than the max size with an i18n error and not call onUpload', async () => {
    const user = userEvent.setup();
    const onUpload = vi.fn();
    render(<ImportUploadForm onUpload={onUpload} isUploading={false} />);

    await user.upload(fileInput(), oversizeZip());
    await user.click(submitButton());

    expect(screen.getByRole('alert')).toHaveTextContent(i18n.t('import.errors.fileTooLarge', { maxMb: MAX_MB }));
    expect(onUpload).not.toHaveBeenCalled();
  });

  it('should mark the submit button busy and disabled while uploading', () => {
    render(<ImportUploadForm onUpload={vi.fn()} isUploading={true} />);

    expect(submitButton()).toHaveAttribute('aria-busy', 'true');
    expect(submitButton()).toBeDisabled();
  });

  it('should disable both the file input and the submit button when disabled', () => {
    render(<ImportUploadForm onUpload={vi.fn()} isUploading={false} disabled />);

    expect(fileInput()).toBeDisabled();
    expect(submitButton()).toBeDisabled();
  });
});
