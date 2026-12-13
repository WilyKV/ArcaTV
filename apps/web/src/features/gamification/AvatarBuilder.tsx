import { useState, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { Avatar } from './Avatar.js';
import { AvataaarsAvatar } from './AvataaarsAvatar.js';
import {
  AVATAR_CATEGORIES,
  randomAvatarConfig,
  type AvatarCategory,
  type AvatarConfig,
} from './avatar-config.js';

export interface AvatarBuilderProps {
  readonly config: AvatarConfig;
  readonly level: number;
  readonly onChange: (next: AvatarConfig) => void;
}

const FIRST_CATEGORY: AvatarCategory = AVATAR_CATEGORIES[0] as AvatarCategory;

/** A single shape choice, previewed as a mini circular avatar. */
function ShapeChoice({
  previewConfig,
  label,
  selected,
  onSelect,
}: {
  readonly previewConfig: AvatarConfig;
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
      className={`flex items-center justify-center overflow-hidden rounded-xl border bg-sky-100 transition ${
        selected ? 'border-sky-400 ring-2 ring-sky-400' : 'border-slate-700 hover:border-slate-500'
      }`}
    >
      <AvataaarsAvatar config={previewConfig} size={52} />
    </button>
  );
}

/** A single colour choice, previewed as a swatch. */
function ColorChoice({
  hex,
  label,
  selected,
  onSelect,
}: {
  readonly hex: string;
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
      title={label}
      className={`h-11 w-11 rounded-full border-2 transition ${
        selected ? 'border-sky-400 ring-2 ring-sky-400' : 'border-slate-700 hover:border-slate-400'
      }`}
      style={{ backgroundColor: hex }}
    />
  );
}

/**
 * "Construis ton avatar" — a character creator built on the vendored avataaars
 * library. The user picks a facet (hair, eyes, clothes, colours, …) from the
 * tab row, then a value shown either as a mini-avatar (shapes) or a swatch
 * (colours). Everything updates a live preview and is persisted via `onChange`.
 * "🎲 Aléatoire" rolls a full random look. The frame ring is earned from the
 * level and shown around the preview.
 */
export function AvatarBuilder({ config, level, onChange }: AvatarBuilderProps): JSX.Element {
  const { t } = useTranslation();
  const [activeKey, setActiveKey] = useState<AvatarCategory['key']>(FIRST_CATEGORY.key);
  const active = AVATAR_CATEGORIES.find((category) => category.key === activeKey) ?? FIRST_CATEGORY;

  return (
    <section className="flex flex-col gap-4 rounded-lg border border-slate-800 bg-slate-900/40 p-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <Avatar config={config} level={level} size={88} label={t('gamification.avatarPreview')} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-sm font-semibold text-slate-100">{t('gamification.avatarTitle')}</span>
          <span className="text-xs text-slate-400">{t('gamification.avatarFrameHint')}</span>
        </div>
        <button
          type="button"
          onClick={() => onChange(randomAvatarConfig())}
          className="ml-auto shrink-0 rounded-md border border-slate-700 bg-slate-800 px-3 py-2 text-sm font-medium text-slate-100 hover:bg-slate-700"
        >
          🎲 {t('gamification.avatarRandomize')}
        </button>
      </div>

      {/* Category tabs */}
      <div className="flex flex-wrap gap-1.5">
        {AVATAR_CATEGORIES.map((category) => {
          const isActive = category.key === activeKey;
          return (
            <button
              key={category.key}
              type="button"
              aria-pressed={isActive}
              onClick={() => setActiveKey(category.key)}
              className={`flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                isActive ? 'bg-sky-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              <span aria-hidden="true">{category.icon}</span>
              {t(`gamification.avatarCategory.${category.labelKey}`)}
            </button>
          );
        })}
      </div>

      {/* Choices for the active category */}
      <div className="flex flex-wrap gap-2" role="group" aria-label={t(`gamification.avatarCategory.${active.labelKey}`)}>
        {active.swatches
          ? active.values.map((value) => (
              <ColorChoice
                key={value}
                hex={active.swatches?.[value] ?? '#000000'}
                label={value}
                selected={config[active.key] === value}
                onSelect={() => onChange({ ...config, [active.key]: value })}
              />
            ))
          : active.values.map((value) => (
              <ShapeChoice
                key={value}
                previewConfig={{ ...config, [active.key]: value }}
                label={value}
                selected={config[active.key] === value}
                onSelect={() => onChange({ ...config, [active.key]: value })}
              />
            ))}
      </div>
    </section>
  );
}
