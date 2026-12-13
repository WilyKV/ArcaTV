import type { FavoriteResponse, ProfileBanner, UpdateProfile } from '@arcatv/shared';
import { useState, type FormEvent, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { AvatarBuilder } from '../gamification/AvatarBuilder.js';
import type { AvatarConfig } from '../gamification/avatar-config.js';

export interface ProfileEditFormProps {
  readonly displayName: string;
  readonly banner: ProfileBanner | null;
  readonly favorites: readonly FavoriteResponse[];
  readonly isSaving: boolean;
  readonly avatarConfig: AvatarConfig;
  readonly avatarLevel: number;
  readonly onAvatarChange: (next: AvatarConfig) => void;
  readonly onSubmit: (update: UpdateProfile) => void;
  readonly onCancel: () => void;
}

const NO_BANNER = '';

function bannerOptionValue(banner: ProfileBanner): string {
  return `${banner.mediaType}:${String(banner.tmdbId)}`;
}

function parseBannerOption(value: string): ProfileBanner | null {
  if (value === NO_BANNER) {
    return null;
  }
  const [mediaType, tmdbId] = value.split(':');
  if ((mediaType !== 'show' && mediaType !== 'movie') || tmdbId === undefined) {
    return null;
  }
  return { mediaType, tmdbId: Number(tmdbId) };
}

/**
 * Inline profile editor: rename (displayName) and pick a banner from the
 * user's favorites (or none). Banner is a TMDB reference, never an upload.
 */
export function ProfileEditForm({
  displayName,
  banner,
  favorites,
  isSaving,
  avatarConfig,
  avatarLevel,
  onAvatarChange,
  onSubmit,
  onCancel,
}: ProfileEditFormProps): JSX.Element {
  const { t } = useTranslation();
  const [name, setName] = useState(displayName);
  const [bannerValue, setBannerValue] = useState(banner !== null ? bannerOptionValue(banner) : NO_BANNER);

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    onSubmit({ displayName: name.trim(), banner: parseBannerOption(bannerValue) });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4 rounded-lg border border-slate-800 bg-slate-900/60 p-4">
      <h2 className="text-lg font-semibold text-slate-100">{t('profile.edit.title')}</h2>

      <label className="flex flex-col gap-1 text-sm">
        <span className="text-slate-300">{t('profile.edit.displayName')}</span>
        <input
          type="text"
          value={name}
          onChange={(event) => setName(event.target.value)}
          minLength={2}
          maxLength={50}
          required
          className="rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
        />
      </label>

      <label className="flex flex-col gap-1 text-sm">
        <span className="text-slate-300">{t('profile.edit.banner')}</span>
        <select
          value={bannerValue}
          onChange={(event) => setBannerValue(event.target.value)}
          className="rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
        >
          <option value={NO_BANNER}>{t('profile.edit.bannerNone')}</option>
          {favorites.map((favorite) => (
            <option key={favorite.id} value={bannerOptionValue({ tmdbId: favorite.tmdbId, mediaType: favorite.mediaType })}>
              {favorite.title}
            </option>
          ))}
        </select>
      </label>

      <AvatarBuilder config={avatarConfig} level={avatarLevel} onChange={onAvatarChange} />

      <div className="flex gap-3">
        <button
          type="submit"
          disabled={isSaving}
          className="rounded-md bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-500 disabled:opacity-60"
        >
          {t('profile.edit.save')}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-md border border-slate-700 px-4 py-2 text-sm text-slate-200 hover:bg-slate-800"
        >
          {t('profile.edit.cancel')}
        </button>
      </div>
    </form>
  );
}
