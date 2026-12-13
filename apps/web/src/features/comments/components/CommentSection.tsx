import { useEffect, useState, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import type { CommentMediaType } from '@arcatv/shared';

import { Spinner } from '../../../components/ui/Spinner.js';
import { useAuth } from '../../../context/AuthContext.js';
import { MAX_COMMENT_BODY_LENGTH } from '@arcatv/shared';
import { useCommentByTarget, useDeleteComment, useUpsertComment } from '../hooks/use-comment.js';

export interface CommentSectionProps {
  readonly mediaType: CommentMediaType;
  readonly tmdbId: number;
}

/**
 * Personal free-text note on a show/movie. CLOUD-ONLY: renders nothing for a
 * non-`cloudEnabled` account (the server also refuses with 403). One comment
 * per title — saving edits the existing note in place.
 */
export function CommentSection({ mediaType, tmdbId }: CommentSectionProps): JSX.Element | null {
  const { t } = useTranslation();
  const { user } = useAuth();
  const cloudEnabled = user?.cloudEnabled === true;

  const target = { mediaType, tmdbId };
  const commentQuery = useCommentByTarget(target, { enabled: cloudEnabled });
  const upsert = useUpsertComment();
  const remove = useDeleteComment(target);

  const [draft, setDraft] = useState('');
  const [isEditing, setIsEditing] = useState(false);

  const saved = commentQuery.data ?? null;

  // Sync the editor's initial value once the saved comment loads/changes, but
  // never clobber an in-progress edit.
  useEffect(() => {
    if (!isEditing) {
      setDraft(saved?.body ?? '');
    }
  }, [saved, isEditing]);

  if (!cloudEnabled) {
    return null;
  }

  const isBusy = upsert.isPending || remove.isPending;
  const trimmed = draft.trim();
  const canSave = trimmed.length > 0 && trimmed !== (saved?.body ?? '') && !isBusy;

  const handleSave = (): void => {
    if (!canSave) return;
    upsert.mutate(
      { mediaType, tmdbId, body: trimmed },
      { onSuccess: () => setIsEditing(false) },
    );
  };

  const handleDelete = (): void => {
    if (saved === null || isBusy) return;
    remove.mutate(saved.id, {
      onSuccess: () => {
        setIsEditing(false);
        setDraft('');
      },
    });
  };

  const showEditor = saved === null || isEditing;

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-slate-900/40 p-4">
      <h2 className="text-lg font-semibold text-slate-100">{t('comments.title')}</h2>

      {commentQuery.isPending && <Spinner />}

      {!commentQuery.isPending && !showEditor && saved !== null && (
        <div className="flex flex-col gap-3">
          <p className="whitespace-pre-wrap text-sm text-slate-200">{saved.body}</p>
          <div className="flex gap-4">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => setIsEditing(true)}
              className="text-xs text-slate-300 underline transition-colors hover:text-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {t('comments.edit')}
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={handleDelete}
              className="text-xs text-rose-400 underline transition-colors hover:text-rose-300 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {t('comments.remove')}
            </button>
          </div>
        </div>
      )}

      {!commentQuery.isPending && showEditor && (
        <div className="flex flex-col gap-2">
          <textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onFocus={() => setIsEditing(true)}
            maxLength={MAX_COMMENT_BODY_LENGTH}
            rows={4}
            placeholder={t('comments.placeholder')}
            aria-label={t('comments.title')}
            className="w-full resize-y rounded-md border border-slate-700 bg-slate-950/60 p-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
          />
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-500">
              {draft.length}/{MAX_COMMENT_BODY_LENGTH}
            </span>
            <div className="flex gap-3">
              {saved !== null && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    setIsEditing(false);
                    setDraft(saved.body);
                  }}
                  className="rounded-md px-3 py-1.5 text-sm text-slate-300 transition-colors hover:text-slate-100 disabled:opacity-60"
                >
                  {t('comments.cancel')}
                </button>
              )}
              <button
                type="button"
                disabled={!canSave}
                onClick={handleSave}
                className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {t('comments.save')}
              </button>
            </div>
          </div>
          {(upsert.isError || remove.isError) && (
            <p className="text-xs text-rose-400">{t('errors.generic')}</p>
          )}
        </div>
      )}
    </section>
  );
}
