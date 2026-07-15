import { useQuery } from '@tanstack/react-query';
import { type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { getAvatars } from '../../lib/api/endpoints/avatars.api.js';
import { Avatar } from './Avatar.js';
import { DEFAULT_AVATARS, defaultAvatarSrc, type AvatarConfig } from './avatar-config.js';

export interface AvatarBuilderProps {
  readonly config: AvatarConfig;
  readonly level: number;
  readonly onChange: (next: AvatarConfig) => void;
}

function AvatarChoice({
  src,
  label,
  selected,
  onSelect,
}: {
  readonly src: string;
  readonly label: string;
  readonly selected: boolean;
  readonly onSelect: () => void;
}): JSX.Element {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={selected}
      onClick={onSelect}
      className={`overflow-hidden rounded-lg border p-0.5 ${
        selected ? 'border-sky-400 ring-2 ring-sky-400' : 'border-slate-700'
      }`}
    >
      <img src={src} alt={label} width={48} height={48} className="h-12 w-12 rounded-md object-cover" />
    </button>
  );
}

/**
 * "Choisis ton avatar" — pick an image from the built-in default avatars plus
 * any admin-uploaded ones (fetched from the catalog; if the fetch fails the
 * defaults still work). The chosen image `src` is stored via onChange. The
 * frame is earned from the level (shown in the preview).
 */
export function AvatarBuilder({ config, level, onChange }: AvatarBuilderProps): JSX.Element {
  const { t } = useTranslation();
  const catalogQuery = useQuery({ queryKey: ['avatars', 'catalog'], queryFn: getAvatars });
  const customAvatars = catalogQuery.data ?? [];

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-slate-900/40 p-4">
      <div className="flex items-center gap-4">
        <Avatar config={config} level={level} size={72} label={t('gamification.avatarPreview')} />
        <div className="flex flex-col gap-1">
          <span className="text-sm font-semibold text-slate-100">{t('gamification.avatarTitle')}</span>
          <span className="text-xs text-slate-400">{t('gamification.avatarFrameHint')}</span>
        </div>
      </div>

      <div className="grid grid-cols-6 gap-2 sm:grid-cols-8">
        {DEFAULT_AVATARS.map((avatar) => {
          const src = defaultAvatarSrc(avatar);
          return (
            <AvatarChoice
              key={avatar.id}
              src={src}
              label={avatar.id}
              selected={config.src === src}
              onSelect={() => onChange({ src })}
            />
          );
        })}
        {customAvatars.map((avatar) => (
          <AvatarChoice
            key={avatar.id}
            src={avatar.image}
            label={avatar.label}
            selected={config.src === avatar.image}
            onSelect={() => onChange({ src: avatar.image })}
          />
        ))}
      </div>
    </section>
  );
}
