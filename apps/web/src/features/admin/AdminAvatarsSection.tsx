import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type ChangeEvent, type FormEvent, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { MAX_AVATAR_IMAGE_LENGTH } from '@arcatv/shared';

import { Button } from '../../components/ui/Button.js';
import { createAvatar, deleteAvatar, getAvatars } from '../../lib/api/endpoints/avatars.api.js';

function readFileAsDataUri(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('read-failed'));
    reader.readAsDataURL(file);
  });
}

/**
 * Admin avatar catalog management: upload character images (stored as data-URIs)
 * and delete them. Users then pick from these + the built-in defaults.
 */
export function AdminAvatarsSection(): JSX.Element {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [label, setLabel] = useState('');
  const [image, setImage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const avatarsQuery = useQuery({ queryKey: ['avatars', 'catalog'], queryFn: getAvatars });

  const createMutation = useMutation({
    mutationFn: (input: { label: string; image: string }) => createAvatar(input),
    onSuccess: () => {
      setLabel('');
      setImage(null);
      if (fileRef.current) fileRef.current.value = '';
      void queryClient.invalidateQueries({ queryKey: ['avatars', 'catalog'] });
    },
    onError: () => setError(t('admin.avatars.error')),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteAvatar(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['avatars', 'catalog'] }),
  });

  async function handleFile(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    setError(null);
    const file = event.target.files?.[0];
    if (file === undefined) return;
    const dataUri = await readFileAsDataUri(file);
    if (dataUri.length > MAX_AVATAR_IMAGE_LENGTH) {
      setError(t('admin.avatars.tooLarge'));
      setImage(null);
      return;
    }
    setImage(dataUri);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (image === null || label.trim().length === 0 || createMutation.isPending) return;
    createMutation.mutate({ label: label.trim(), image });
  }

  const avatars = avatarsQuery.data ?? [];

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">{t('admin.avatars.title')}</h2>

      <form onSubmit={handleSubmit} className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-800 p-3">
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-slate-300">{t('admin.avatars.label')}</span>
          <input
            type="text"
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            maxLength={60}
            className="rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-slate-300">{t('admin.avatars.image')}</span>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            onChange={(event) => void handleFile(event)}
            className="text-sm text-slate-300"
          />
        </label>
        {image !== null && <img src={image} alt="" width={48} height={48} className="h-12 w-12 rounded-md object-cover" />}
        <Button type="submit" disabled={image === null || label.trim().length === 0 || createMutation.isPending}>
          {t('admin.avatars.add')}
        </Button>
      </form>
      {error !== null && <p className="text-sm text-rose-400">{error}</p>}

      {avatars.length === 0 ? (
        <p className="text-sm text-slate-400">{t('admin.avatars.empty')}</p>
      ) : (
        <ul className="flex flex-wrap gap-3">
          {avatars.map((avatar) => (
            <li key={avatar.id} className="flex flex-col items-center gap-1">
              <img src={avatar.image} alt={avatar.label} width={56} height={56} className="h-14 w-14 rounded-md object-cover" />
              <span className="max-w-14 truncate text-xs text-slate-400">{avatar.label}</span>
              <button
                type="button"
                onClick={() => deleteMutation.mutate(avatar.id)}
                className="text-xs text-rose-400 underline hover:text-rose-300"
              >
                {t('admin.avatars.delete')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
