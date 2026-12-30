import { assistantConnectionListSchema, assistantTokenListSchema } from '@arcatv/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { Spinner } from '../../components/ui/Spinner.js';
import { apiRequest, apiRequestParsed, publicApiUrl } from '../../lib/api/client.js';

export function AssistantAccessSection({ userId }: { readonly userId: string }): JSX.Element {
  const { t, i18n } = useTranslation();
  const client = useQueryClient();
  const queryKey = ['assistant-connections', userId];
  const endpoint = publicApiUrl('/mcp').href;
  const access = useQuery({
    queryKey,
    queryFn: async () => {
      const [oauth, legacy] = await Promise.all([
        apiRequestParsed(assistantConnectionListSchema, '/assistant/oauth/connections'),
        apiRequestParsed(assistantTokenListSchema, '/assistant/tokens'),
      ]);
      return [
        ...oauth.connections.map((item) => ({ ...item, legacy: false })),
        ...legacy.tokens.map((item) => ({ ...item, legacy: true })),
      ];
    },
  });
  const revoke = useMutation({
    mutationFn: (item: { id: string; legacy: boolean }) => apiRequest(
      (item.legacy ? '/assistant/tokens/' : '/assistant/oauth/connections/') + item.id,
      { method: 'DELETE' },
    ),
    onSuccess: () => void client.invalidateQueries({ queryKey }),
  });

  return (
    <section className="space-y-4 rounded-lg border border-slate-800 bg-slate-900/40 p-4">
      <div className="space-y-1">
        <h2 className="font-semibold text-slate-100">{t('settings.assistant.title')}</h2>
        <p className="text-sm text-slate-400">{t('settings.assistant.intro')}</p>
        <code className="block text-xs break-all text-sky-300">{endpoint}</code>
      </div>
      {(access.isError || revoke.isError) && <ErrorBanner message={t('errors.generic')} />}
      {access.isPending && <Spinner />}
      {access.data?.length === 0 && <p className="text-sm text-slate-400">{t('settings.assistant.noConnections')}</p>}
      {access.data && access.data.length > 0 && (
        <ul className="space-y-2">
          {access.data.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-800 p-2 text-sm">
              <div className="min-w-0">
                <p className="font-medium break-words text-slate-100">{item.label}</p>
                <p className="text-xs text-slate-400">
                  {t(item.access === 'write' ? 'settings.assistant.write' : 'settings.assistant.read')}
                  {' · '}
                  {t(item.legacy ? 'settings.assistant.expires' : 'settings.assistant.linked', {
                    date: new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(item.legacy ? item.expiresAt : item.createdAt)),
                  })}
                </p>
              </div>
              <button type="button" disabled={revoke.isPending} onClick={() => revoke.mutate(item)}
                aria-label={t('settings.assistant.revokeNamed', { name: item.label })}
                className="min-h-10 rounded-md px-2 text-sm text-rose-300 hover:bg-rose-950 disabled:opacity-60">
                {t('settings.assistant.revoke')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
