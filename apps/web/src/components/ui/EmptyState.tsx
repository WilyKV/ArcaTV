import type { JSX, ReactNode } from 'react';

export interface EmptyStateProps {
  readonly title: string;
  readonly description?: string | undefined;
  readonly action?: ReactNode | undefined;
}

/**
 * Placeholder shown when a collection has no items: a title, an optional
 * explanatory description, and an optional call-to-action (e.g. a link).
 */
export function EmptyState({ title, description, action }: EmptyStateProps): JSX.Element {
  return (
    <div className="flex flex-col items-center gap-3 rounded-md border border-slate-800 bg-slate-900/40 px-6 py-10 text-center">
      <p className="text-base font-medium text-slate-200">{title}</p>
      {description !== undefined && <p className="text-sm text-slate-400">{description}</p>}
      {action !== undefined && <div className="mt-2">{action}</div>}
    </div>
  );
}
