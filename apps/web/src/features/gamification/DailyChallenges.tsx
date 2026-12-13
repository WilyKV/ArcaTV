import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import type { ChallengeStatus } from '@arcatv/shared';

function ChallengeRow({ challenge }: { readonly challenge: ChallengeStatus }): JSX.Element {
  const { t } = useTranslation();
  const title = t(`gamification.challenges.${challenge.id}`, { count: challenge.target });
  return (
    <li className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className={challenge.done ? 'text-emerald-400' : 'text-slate-200'}>
          {challenge.done ? '✅ ' : ''}
          {title}
        </span>
        <span className="shrink-0 text-xs text-slate-400">
          {Math.min(challenge.current, challenge.target)}/{challenge.target}
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800" aria-hidden="true">
        <div
          className={`h-full rounded-full ${challenge.done ? 'bg-emerald-500' : 'bg-sky-500'}`}
          style={{ width: `${String(challenge.progressPercent)}%` }}
        />
      </div>
    </li>
  );
}

export function DailyChallenges({ challenges }: { readonly challenges: readonly ChallengeStatus[] }): JSX.Element {
  const { t } = useTranslation();
  const done = challenges.filter((c) => c.done).length;
  return (
    <section className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-slate-900/40 p-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-slate-100">{t('gamification.challengesTitle')}</h2>
        <span className="text-sm text-slate-400">{t('gamification.challengesDone', { done, total: challenges.length })}</span>
      </div>
      <ul className="flex flex-col gap-3">
        {challenges.map((challenge) => (
          <ChallengeRow key={challenge.id} challenge={challenge} />
        ))}
      </ul>
    </section>
  );
}
