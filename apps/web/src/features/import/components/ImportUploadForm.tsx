import { useState, type FormEvent, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '../../../components/ui/Button.js';
import { MAX_IMPORT_FILE_SIZE_BYTES, ZIP_EXTENSION_PATTERN } from '../import.constants.js';

export interface ImportUploadFormProps {
  readonly onUpload: (file: File) => void;
  readonly isUploading: boolean;
  readonly disabled?: boolean;
}

const MAX_MB = MAX_IMPORT_FILE_SIZE_BYTES / (1024 * 1024);

/**
 * File-picker form for a TV Time GDPR export. Validation runs on submit:
 * rejects non-`.zip` names and oversize files with an i18n error, otherwise
 * calls `onUpload` with the selected file.
 */
export function ImportUploadForm({ onUpload, isUploading, disabled = false }: ImportUploadFormProps): JSX.Element {
  const { t } = useTranslation();
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    // A browser (and userEvent) already filters non-.zip files out via the
    // `accept` attribute, so an empty selection at submit time means the user
    // has no valid archive picked — surface the same "invalid type" guidance.
    if (file === null || !ZIP_EXTENSION_PATTERN.test(file.name)) {
      setError(t('import.errors.invalidType'));
      return;
    }
    if (file.size > MAX_IMPORT_FILE_SIZE_BYTES) {
      setError(t('import.errors.fileTooLarge', { maxMb: MAX_MB }));
      return;
    }
    setError(null);
    onUpload(file);
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-sm text-slate-300">
        {t('import.selectFile')}
        <input
          type="file"
          accept=".zip"
          disabled={disabled}
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          className="text-sm text-slate-300 file:mr-3 file:rounded-md file:border-0 file:bg-slate-800 file:px-3 file:py-1.5 file:text-slate-200"
        />
      </label>

      {error !== null && (
        <div role="alert" className="text-sm text-red-400">
          {error}
        </div>
      )}

      <Button type="submit" isLoading={isUploading} disabled={disabled}>
        {t('import.upload')}
      </Button>
    </form>
  );
}
