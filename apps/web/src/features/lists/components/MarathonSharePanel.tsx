import type { ListDetailResponse } from '@arcatv/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '../../../components/ui/Button.js';
import { ErrorBanner } from '../../../components/ui/ErrorBanner.js';
import { Spinner } from '../../../components/ui/Spinner.js';
import { storageModeStore } from '../../../lib/storage/storage-mode.js';
import { getMarathonShareStatus } from '../../../lib/api/endpoints/marathon-shares.api.js';
import { publishMarathonShare, revokeMarathonShare } from '../../../lib/api/endpoints/marathon-shares.storage.js';

export function MarathonSharePanel({ list }: { readonly list: ListDetailResponse }): JSX.Element {
  const { t } = useTranslation();
  const fieldId = useId();
  const queryClient = useQueryClient();
  const queryKey = ['lists', list.id, 'public-share', storageModeStore.get().userId];
  const share = useQuery({ queryKey, queryFn: () => getMarathonShareStatus(list.id), retry: false });
  const [copyState, setCopyState] = useState<'copied' | 'manual' | null>(null);
  const [coverChoice, setCoverChoice] = useState<boolean>();
  const [progressChoice, setProgressChoice] = useState<boolean>();
  const includeCover = Boolean(list.coverImage && (coverChoice ?? share.data?.includesCover));
  const includeProgress = progressChoice ?? share.data?.includesProgress ?? false;
  const mutation = useMutation({
    mutationFn: async (action: 'publish' | 'revoke') => {
      if (action === 'publish') return publishMarathonShare(list, { includeCover, includeProgress });
      await revokeMarathonShare(list.id);
      return { shareId: null };
    },
    onSuccess: (value) => {
      queryClient.setQueryData(queryKey, value);
      setCopyState(null);
      setCoverChoice(undefined);
      setProgressChoice(undefined);
    },
  });
  const shareId = share.data?.shareId;
  const url = shareId ? new URL(`/marathon/${shareId}`, window.location.origin).href : null;

  async function copyLink(link: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(link);
      setCopyState('copied');
    } catch {
      setCopyState('manual');
      const field = document.getElementById(fieldId);
      if (field instanceof HTMLInputElement) {
        field.focus();
        field.select();
      }
    }
  }

  return (
    <section id="marathon-sharing" className="rounded-xl border border-sky-900/80 bg-slate-950/60 p-4" aria-label={t('lists.shareTitle')}>
      <h2 className="font-semibold text-slate-100">{t('lists.shareTitle')}</h2>
      <p className="mt-1 text-sm leading-6 text-slate-300">{t('lists.shareExplanation')}</p>
      {share.isPending && <Spinner />}
      {(share.isError || mutation.isError) && <ErrorBanner message={t('lists.shareError')} />}
      {url && (
        <div className="mt-3 space-y-2">
          <label htmlFor={fieldId} className="block text-xs font-medium text-slate-300">{t('lists.publicLink')}</label>
          <div className="flex flex-wrap gap-2">
            <input id={fieldId} value={url} readOnly onFocus={(event) => event.target.select()}
              className="min-h-11 min-w-0 flex-1 basis-52 rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm text-slate-100 focus-visible:outline-2 focus-visible:outline-sky-400" />
            <Button type="button" onClick={() => void copyLink(url)}>{t('lists.copyLink')}</Button>
          </div>
          {copyState && <p role="status" className="text-sm text-sky-200">{t(copyState === 'copied' ? 'lists.linkCopied' : 'lists.copyLinkManually')}</p>}
          <p className="text-sm text-slate-400">{t('lists.shareUpdateHint')}</p>
        </div>
      )}
      {!share.isPending && !share.isError && (
        <div className="mt-3 space-y-3">
          {list.coverImage && (
            <label className="flex min-h-10 items-center gap-2 text-sm text-slate-200">
              <input type="checkbox" className="size-4 shrink-0 accent-sky-400" checked={includeCover}
                disabled={mutation.isPending} onChange={(event) => setCoverChoice(event.currentTarget.checked)} />
              {t('lists.includePublicCover')}
            </label>
          )}
          <div className="flex min-h-10 items-start gap-2 text-sm text-slate-200">
            <input id={fieldId + '-progress'} type="checkbox" className="mt-0.5 size-4 shrink-0 accent-sky-400" checked={includeProgress}
              disabled={mutation.isPending} onChange={(event) => setProgressChoice(event.currentTarget.checked)}
              aria-describedby={fieldId + '-progress-hint'} />
            <div>
              <label htmlFor={fieldId + '-progress'} className="block">{t('lists.includePublicProgress')}</label>
              <p className="text-xs leading-5 text-slate-400" id={fieldId + '-progress-hint'}>{t('lists.shareProgressHint')}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {url && <a className="inline-flex min-h-11 items-center px-2 text-sm text-sky-300 underline" href={url} target="_blank" rel="noreferrer">{t('lists.previewLink')}</a>}
            <Button type="button" isLoading={mutation.isPending && mutation.variables === 'publish'} disabled={mutation.isPending}
              className={url ? 'bg-slate-800' : ''} onClick={() => mutation.mutate('publish')}>
              {t(url ? 'lists.updateShare' : 'lists.publishShare')}
            </Button>
            {url && <button className="min-h-11 rounded-md px-2 text-sm text-rose-300 hover:bg-slate-800"
              type="button" disabled={mutation.isPending} onClick={() => mutation.mutate('revoke')}>{t('lists.revokeShare')}</button>}
          </div>
        </div>
      )}
    </section>
  );
}
