import { useState, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * Roughly how many characters fit in three lines of the fiche's description
 * column. Above it, a synopsis is almost certainly clamped by `line-clamp-3`,
 * so we surface a "voir plus / voir moins" toggle; below it the text fits and
 * no toggle is shown. A length heuristic (not DOM measurement) keeps this
 * deterministic and testable across viewports and jsdom, at the cost of an
 * occasional harmless toggle on very wide desktop columns.
 */
const CLAMP_CHAR_THRESHOLD = 180;

/**
 * The movie/show synopsis, clamped to three lines on the fiche with a toggle to
 * expand/collapse. Renders nothing when there is no overview.
 */
export function ExpandableOverview({ text }: { readonly text: string | null }): JSX.Element | null {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);

  const trimmed = text?.trim() ?? '';
  if (trimmed === '') return null;

  const canToggle = trimmed.length > CLAMP_CHAR_THRESHOLD;

  return (
    <div className="flex flex-col items-start gap-1">
      <p className={`text-sm leading-relaxed text-slate-200 ${expanded ? '' : 'line-clamp-3'}`}>{trimmed}</p>
      {canToggle && (
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          aria-expanded={expanded}
          className="text-xs font-semibold text-sky-400 transition-colors hover:text-sky-300"
        >
          {expanded ? t('media.showLess') : t('media.showMore')}
        </button>
      )}
    </div>
  );
}
