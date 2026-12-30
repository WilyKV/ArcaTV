import { assistantConsentResultSchema, assistantConsentSchema, oauthRequestIdSchema, type AssistantAccess } from '@arcatv/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '../../components/ui/Button.js';
import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { Spinner } from '../../components/ui/Spinner.js';
import { useAuth } from '../../context/AuthContext.js';
import { apiRequestParsed } from '../../lib/api/client.js';

export function AssistantConsentPage({ requestId }: { readonly requestId: string }): JSX.Element {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [canModify, setCanModify] = useState(false);
  const valid = oauthRequestIdSchema.safeParse(requestId).success;
  const path = '/assistant/oauth/consent/' + encodeURIComponent(requestId);
  const consent = useQuery({
    enabled: valid && user?.cloudEnabled === true,
    queryKey: ['assistant-oauth-consent', requestId, user?.id],
    queryFn: () => apiRequestParsed(assistantConsentSchema, path),
    retry: false,
  });
  const decision = useMutation({
    mutationFn: (permission: AssistantAccess | 'deny') =>
      apiRequestParsed(assistantConsentResultSchema, path, { method: 'POST', body: { decision: permission } }),
    onSuccess: ({ redirectUrl }) => window.location.assign(redirectUrl),
  });

  return (
    <section className="mx-auto w-full max-w-lg space-y-5 rounded-2xl border border-slate-800 bg-slate-900 p-5 text-slate-100 sm:p-7">
      <div className="space-y-2">
        <h1 className="text-xl font-semibold">{t('settings.assistant.consentTitle')}</h1>
        {user !== null && <p className="break-all text-sm text-slate-300">{user.displayName} · {user.email}</p>}
      </div>
      {user?.cloudEnabled !== true ? <ErrorBanner message={t('settings.assistant.cloudRequired')} /> : (
        <>
          {!valid || consent.isError || decision.isError ? <ErrorBanner message={t('settings.assistant.consentError')} /> : null}
          {valid && consent.isPending && <Spinner />}
          {consent.data && !decision.isError && (
            <>
              <p className="text-sm text-slate-300">{t('settings.assistant.consentIntro', { client: consent.data.clientName })}</p>
              {consent.data.canWrite && (
                <label className="flex items-start gap-3 rounded-xl border border-slate-700 p-3 text-sm">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 accent-sky-400" checked={canModify}
                    onChange={(event) => setCanModify(event.target.checked)} disabled={decision.isPending} />
                  <span>{t('settings.assistant.allowWrite')}</span>
                </label>
              )}
              <div className="flex flex-wrap gap-3">
                <Button type="button" isLoading={decision.isPending}
                  onClick={() => decision.mutate(canModify ? 'write' : 'read')}>
                  {t('settings.assistant.authorize')}
                </Button>
                <button type="button" disabled={decision.isPending} onClick={() => decision.mutate('deny')}
                  className="min-h-10 rounded-md border border-slate-700 px-4 text-sm text-slate-200 hover:bg-slate-800 disabled:opacity-60">
                  {t('settings.assistant.deny')}
                </button>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
