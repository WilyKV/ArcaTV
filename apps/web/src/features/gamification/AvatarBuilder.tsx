import { type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { Avatar } from './Avatar.js';
import {
  AVATAR_BACKGROUND_COLORS,
  AVATAR_STYLES,
  buildAvatarDataUri,
  type AvatarConfig,
} from './avatar-config.js';

export interface AvatarBuilderProps {
  readonly config: AvatarConfig;
  readonly level: number;
  readonly onChange: (next: AvatarConfig) => void;
}

function randomSeed(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().slice(0, 12) : String(Date.now());
}

/**
 * "Construis ton avatar" powered by DiceBear: pick an art style (live preview
 * gallery), a background colour, and roll the dice for a new character. The
 * frame is earned automatically from the level (shown in the big preview).
 * Persisting is the caller's job (onChange → useAvatar).
 */
export function AvatarBuilder({ config, level, onChange }: AvatarBuilderProps): JSX.Element {
  const { t } = useTranslation();

  return (
    <section className="flex flex-col gap-4 rounded-lg border border-slate-800 bg-slate-900/40 p-4">
      <h2 className="text-lg font-semibold text-slate-100">{t('gamification.avatarTitle')}</h2>

      <div className="flex items-center gap-4">
        <Avatar config={config} level={level} size={80} label={t('gamification.avatarPreview')} />
        <div className="flex flex-col gap-2">
          <p className="text-sm text-slate-400">{t('gamification.avatarFrameHint')}</p>
          <button
            type="button"
            onClick={() => onChange({ ...config, seed: randomSeed() })}
            className="w-fit rounded-md bg-sky-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-500"
          >
            🎲 {t('gamification.avatarRandomize')}
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-xs font-medium uppercase tracking-wide text-slate-500">{t('gamification.avatarStyle')}</span>
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 md:grid-cols-9">
          {AVATAR_STYLES.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-label={option.id}
              aria-pressed={config.style === option.id}
              onClick={() => onChange({ ...config, style: option.id })}
              className={`overflow-hidden rounded-md border p-0.5 ${
                config.style === option.id ? 'border-sky-400 ring-2 ring-sky-400' : 'border-slate-700'
              }`}
            >
              <img
                src={buildAvatarDataUri({ ...config, style: option.id })}
                alt={option.id}
                width={48}
                height={48}
                className="h-full w-full rounded"
              />
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-xs font-medium uppercase tracking-wide text-slate-500">{t('gamification.avatarBackground')}</span>
        <div className="flex flex-wrap gap-2">
          {AVATAR_BACKGROUND_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={color}
              aria-pressed={config.backgroundColor === color}
              onClick={() => onChange({ ...config, backgroundColor: color })}
              style={{ backgroundColor: `#${color}` }}
              className={`h-8 w-8 rounded-full ${
                config.backgroundColor === color ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-900' : ''
              }`}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
