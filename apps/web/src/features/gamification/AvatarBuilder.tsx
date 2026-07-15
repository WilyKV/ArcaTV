import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { Avatar } from './Avatar.js';
import { AVATAR_BACKGROUNDS, AVATAR_FACES, type AvatarConfig } from './avatar-config.js';

export interface AvatarBuilderProps {
  readonly config: AvatarConfig;
  readonly level: number;
  readonly onChange: (next: AvatarConfig) => void;
}

/**
 * "Construis ton avatar" — pick a background and a face; the frame is earned
 * automatically from the level (shown live in the preview). Persisting is the
 * caller's job (via onChange → useAvatar).
 */
export function AvatarBuilder({ config, level, onChange }: AvatarBuilderProps): JSX.Element {
  const { t } = useTranslation();

  return (
    <section className="flex flex-col gap-4 rounded-lg border border-slate-800 bg-slate-900/40 p-4">
      <h2 className="text-lg font-semibold text-slate-100">{t('gamification.avatarTitle')}</h2>

      <div className="flex items-center gap-4">
        <Avatar config={config} level={level} size={72} label={t('gamification.avatarPreview')} />
        <p className="text-sm text-slate-400">{t('gamification.avatarFrameHint')}</p>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-xs font-medium uppercase tracking-wide text-slate-500">{t('gamification.avatarBackground')}</span>
        <div className="flex flex-wrap gap-2">
          {AVATAR_BACKGROUNDS.map((bg) => (
            <button
              key={bg.id}
              type="button"
              aria-label={bg.id}
              aria-pressed={config.background === bg.id}
              onClick={() => onChange({ ...config, background: bg.id })}
              className={`h-8 w-8 rounded-full ${bg.className} ${
                config.background === bg.id ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-900' : ''
              }`}
            />
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-xs font-medium uppercase tracking-wide text-slate-500">{t('gamification.avatarFace')}</span>
        <div className="flex flex-wrap gap-2">
          {AVATAR_FACES.map((face) => (
            <button
              key={face}
              type="button"
              aria-label={face}
              aria-pressed={config.face === face}
              onClick={() => onChange({ ...config, face })}
              className={`flex h-9 w-9 items-center justify-center rounded-md border text-xl ${
                config.face === face ? 'border-sky-400 bg-slate-800' : 'border-slate-700'
              }`}
            >
              <span aria-hidden="true">{face}</span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
