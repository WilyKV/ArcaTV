import { listCoverImageSchema, MAX_LIST_COVER_LENGTH } from '@arcatv/shared';
import { useState, type ChangeEvent, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { MarathonCover } from './MarathonCover.js';

const SUPPORTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_FILE_BYTES = 15 * 1024 * 1024;

async function prepareCover(file: File): Promise<string> {
  const previewUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = previewUrl;
    await image.decode();
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (context === null) throw new Error('Image processing is unavailable.');

    const cropWidth = Math.min(image.naturalWidth, image.naturalHeight * 16 / 9);
    const cropHeight = cropWidth * 9 / 16;
    const left = (image.naturalWidth - cropWidth) / 2;
    const top = (image.naturalHeight - cropHeight) / 2;
    for (const width of [960, 640]) {
      canvas.width = width;
      canvas.height = width * 9 / 16;
      context.fillStyle = '#0f172a';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, left, top, cropWidth, cropHeight, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.85, 0.65, 0.45]) {
        const data = canvas.toDataURL('image/jpeg', quality);
        if (data.length <= MAX_LIST_COVER_LENGTH) return listCoverImageSchema.parse(data);
      }
    }
    throw new Error('Cover exceeds the stored image limit.');
  } finally {
    URL.revokeObjectURL(previewUrl);
  }
}

interface MarathonCoverFieldProps {
  readonly id: string;
  readonly image?: string | null | undefined;
  readonly preparing: boolean;
  readonly disabled: boolean;
  readonly onPreparing: (preparing: boolean) => void;
  readonly onChange: (image: string | null) => void;
}

export function MarathonCoverField({
  id, image, preparing, disabled, onPreparing, onChange,
}: MarathonCoverFieldProps): JSX.Element {
  const { t } = useTranslation();
  const [error, setError] = useState(false);
  const helpId = id + '-help';

  async function handleFile(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (file === undefined) return;
    if (!SUPPORTED_IMAGE_TYPES.includes(file.type) || file.size > MAX_FILE_BYTES) {
      setError(true);
      return;
    }
    setError(false);
    onPreparing(true);
    try {
      onChange(await prepareCover(file));
    } catch {
      setError(true);
    } finally {
      onPreparing(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-950/40 p-3 sm:flex-row sm:items-center">
      <MarathonCover image={image} className="w-full rounded-lg sm:w-40 sm:shrink-0" />
      <div className="min-w-0 space-y-2">
        <label htmlFor={id} className="block text-sm font-medium text-slate-100">{t('lists.coverLabel')}</label>
        <input
          id={id}
          type="file"
          accept={SUPPORTED_IMAGE_TYPES.join(',')}
          disabled={disabled || preparing}
          aria-describedby={helpId}
          onChange={(event) => void handleFile(event)}
          className="block w-full text-sm text-slate-300 file:mr-3 file:cursor-pointer file:rounded-md file:border-0 file:bg-slate-800 file:px-3 file:py-2 file:text-sm file:text-slate-100 focus-visible:outline-2 focus-visible:outline-sky-400 disabled:opacity-60"
        />
        <p id={helpId} className="text-xs text-slate-400">{t('lists.coverHint')}</p>
        {preparing && <p role="status" className="text-sm text-slate-300">{t('lists.coverPreparing')}</p>}
        {error && <p role="alert" className="text-sm text-rose-300">{t('lists.coverError')}</p>}
        {image && (
          <button type="button" disabled={disabled || preparing} className="min-h-9 text-sm text-sky-300 underline disabled:opacity-60" onClick={() => {
            setError(false);
            onChange(null);
          }}>
            {t('lists.coverRemove')}
          </button>
        )}
      </div>
    </div>
  );
}
