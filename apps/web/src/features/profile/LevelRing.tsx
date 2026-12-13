import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import type { LevelProgress } from '@arcatv/shared';

/**
 * The gamification "Level Ring": a circular progress ring around the level
 * number, with a caption showing how far the user is toward the next level.
 * XP/level are derived on-device from the stats read-model, so this is purely
 * presentational. Respects prefers-reduced-motion by never animating.
 */
export function LevelRing({ progress, size = 72 }: { readonly progress: LevelProgress; readonly size?: number }): JSX.Element {
  const { t } = useTranslation();
  const stroke = 6;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const filled = (Math.min(100, Math.max(0, progress.progressPercent)) / 100) * circumference;

  return (
    <div className="flex items-center gap-3">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${String(size)} ${String(size)}`} className="-rotate-90" aria-hidden="true">
          <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="#1e293b" strokeWidth={stroke} />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="#38bdf8"
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${String(filled)} ${String(circumference)}`}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
          <span className="text-lg font-bold text-slate-50">{progress.level}</span>
        </div>
      </div>
      <div className="flex flex-col">
        <span className="text-sm font-semibold text-slate-100">{t('profile.level.title', { level: progress.level })}</span>
        <span className="text-xs text-slate-400">
          {t('profile.level.progress', { percent: progress.progressPercent, next: progress.level + 1 })}
        </span>
      </div>
    </div>
  );
}
