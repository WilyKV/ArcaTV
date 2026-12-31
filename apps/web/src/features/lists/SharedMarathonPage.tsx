import { marathonShareIdSchema } from '@arcatv/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '../../components/ui/Button.js';
import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { PosterImage } from '../../components/ui/PosterImage.js';
import { Spinner } from '../../components/ui/Spinner.js';
import { useAuth } from '../../context/AuthContext.js';
import { getSharedMarathon } from '../../lib/api/endpoints/marathon-shares.api.js';
import { copySharedMarathon } from '../../lib/api/endpoints/marathon-shares.storage.js';
import { MarathonCover } from './components/MarathonCover.js';
import { SharedMarathonChecklist } from './components/SharedMarathonChecklist.js';
import { useMarathonDuration } from './hooks/use-marathon-duration.js';

export function SharedMarathonPage(): JSX.Element {
  const { t } = useTranslation();
  const { user, status } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { shareId } = useParams({ from: '/marathon/$shareId' });
  const valid = marathonShareIdSchema.safeParse(shareId).success;
  const shared = useQuery({
    queryKey: ['shared-marathon', shareId],
    queryFn: () => getSharedMarathon(shareId),
    enabled: valid, retry: false, staleTime: 0,
  });
  const copy = useMutation({
    mutationFn: () => copySharedMarathon(shareId),
    onSuccess: ({ listId }) => {
      void queryClient.invalidateQueries({ queryKey: ['lists'] });
      void navigate({ to: '/lists/$listId', params: { listId } });
    },
  });
  const marathon = shared.data;
  const duration = useMarathonDuration(marathon?.duration);
  const artwork = [...new Set(marathon?.items.flatMap((item) => item.posterPath ? [item.posterPath] : []) ?? [])].slice(0, 3);
  const checklistKey = 'arcatv:public-marathon:' + shareId + ':' + (user?.id ?? 'guest');

  return (
    <main className="mx-auto min-h-dvh max-w-3xl space-y-5 px-4 py-8 text-slate-100 sm:px-7 sm:py-12">
      <Link to="/" className="inline-block text-lg font-bold text-sky-200 underline-offset-4 hover:underline">ArcaTV</Link>
      {valid && shared.isPending && <Spinner />}
      {(!valid || shared.isError) && <ErrorBanner message={t('lists.shareUnavailable')} />}
      {valid && !shared.isError && marathon && (
        <>
          <header className="overflow-hidden rounded-2xl border border-sky-900/80 bg-linear-to-br from-sky-950 via-slate-900 to-slate-950">
            {marathon.coverImage ? <MarathonCover image={marathon.coverImage} /> : artwork.length > 0 && (
              <div aria-hidden="true" className="flex items-center justify-center gap-3 border-b border-sky-900/50 bg-slate-950/35 p-4 sm:gap-4 sm:p-5">
                {artwork.map((posterPath) => (
                  <div key={posterPath} className="w-full max-w-28 basis-1/3 overflow-hidden rounded-lg border border-slate-700/80 shadow-lg sm:max-w-36">
                    <PosterImage posterPath={posterPath} alt="" />
                  </div>
                ))}
              </div>
            )}
            <div className="space-y-4 p-5 sm:p-7">
              <div className="space-y-1">
                <p className="text-sm font-medium text-sky-200">{t('lists.sharedMarathon')}</p>
                <h1 className="text-2xl font-semibold break-words sm:text-4xl">{marathon.name}</h1>
                {marathon.description && <p className="pt-1 text-sm leading-6 break-words whitespace-pre-wrap text-slate-300">{marathon.description}</p>}
              </div>
              <div className="flex flex-wrap gap-2 text-sm text-slate-200">
                <span className="rounded-full bg-slate-800/80 px-3 py-1">{t('lists.itemCount', { count: marathon.items.length })}</span>
                {duration && <span className="rounded-full bg-slate-800/80 px-3 py-1">{duration}</span>}
              </div>
              {user ? (
                <div className="space-y-2">
                  <Button type="button" isLoading={copy.isPending} onClick={() => copy.mutate()}>{t('lists.copyMarathon')}</Button>
                  {copy.isError && <ErrorBanner message={t('lists.copyMarathonError')} />}
                </div>
              ) : (
                <Link to="/login" search={{ redirect: `/marathon/${shareId}` }}
                  className="inline-flex min-h-11 items-center rounded-md bg-sky-800 px-3 text-sm font-medium hover:bg-sky-700">
                  {t('lists.signInToCopy')}
                </Link>
              )}
            </div>
          </header>
          {marathon.items.length > 0
            ? <SharedMarathonChecklist key={checklistKey} storageKey={checklistKey} marathon={marathon} canTrack={status !== 'loading'} />
            : <p className="text-sm text-slate-400">{t('lists.emptyItems')}</p>}
          <footer className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <a href="https://www.themoviedb.org/" rel="noreferrer">
              <img src="/tmdb-blue-short.svg" alt="The Movie Database" width={80} height={11} />
            </a>
            <span>This product uses the TMDB API but is not endorsed or certified by TMDB.</span>
          </footer>
        </>
      )}
    </main>
  );
}
