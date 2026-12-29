import {
  assistantAccessSchema, assistantTokenListSchema, createdAssistantTokenSchema, type AssistantAccess,
} from '@arcatv/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '../../components/ui/Button.js';
import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { Field } from '../../components/ui/Field.js';
import { Spinner } from '../../components/ui/Spinner.js';
import { apiRequest, apiRequestParsed } from '../../lib/api/client.js';

export function AssistantAccessSection({ userId }: { readonly userId: string }): JSX.Element {
  const { t, i18n } = useTranslation();
  const client = useQueryClient();
  const queryKey = ['assistant-tokens', userId];
  const [label, setLabel] = useState('');
  const [access, setAccess] = useState<AssistantAccess>('read');
  const [secret, setSecret] = useState<string>();
  const [copied, setCopied] = useState(false);
  const endpoint = new URL('/api/v1/mcp', window.location.origin).href;
  const tokens = useQuery({
    queryKey,
    queryFn: () => apiRequestParsed(assistantTokenListSchema, '/assistant/tokens', { auth: true }),
  });

  const create = useMutation({
    mutationFn: async () => {
      const result = await apiRequestParsed(createdAssistantTokenSchema, '/assistant/tokens', {
        auth: true, method: 'POST', body: { label: label.trim(), access },
      });
      setSecret(result.token);
      setCopied(false);
    },
    onSuccess: () => {
      setLabel('');
      void client.invalidateQueries({ queryKey });
    },
  });
  const revoke = useMutation({
    mutationFn: (id: string) => apiRequest('/assistant/tokens/' + id, { auth: true, method: 'DELETE' }),
    onSuccess: () => {
      setSecret(undefined);
      void client.invalidateQueries({ queryKey });
    },
  });

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (label.trim() && !create.isPending) create.mutate();
  }

  async function copy(): Promise<void> {
    if (secret === undefined) return;
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
    } catch {
      document.getElementById('assistant-token-secret')?.focus();
    }
  }

  return (
    <section className="space-y-4 rounded-lg border border-slate-800 bg-slate-900/40 p-4">
      <div className="space-y-1">
        <h2 className="font-semibold text-slate-100">{t('settings.assistant.title')}</h2>
        <p className="text-sm text-slate-400">{t('settings.assistant.intro')}</p>
        <code className="block text-xs break-all text-sky-300">{endpoint}</code>
      </div>
      {(create.isError || revoke.isError || tokens.isError) && <ErrorBanner message={t('errors.generic')} />}
      <form className="flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={submit}>
        <div className="min-w-0 flex-1">
          <Field id="assistant-token-label" label={t('settings.assistant.label')} value={label} maxLength={60}
            onChange={(event) => setLabel(event.target.value)} required placeholder="Codex" />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="assistant-token-access" className="text-sm text-slate-100">{t('settings.assistant.permissions')}</label>
          <select id="assistant-token-access" value={access}
            className="min-h-10 rounded-md border border-slate-700 bg-slate-950 px-2 text-sm text-slate-100"
            onChange={(event) => setAccess(assistantAccessSchema.parse(event.target.value))}
          >
            <option value="read">{t('settings.assistant.read')}</option>
            <option value="write">{t('settings.assistant.write')}</option>
          </select>
        </div>
        <Button type="submit" disabled={!label.trim()} isLoading={create.isPending}>{t('settings.assistant.create')}</Button>
      </form>
      {secret !== undefined && (
        <div className="space-y-2 rounded-lg border border-sky-800 bg-slate-950 p-3">
          <p className="text-sm text-sky-200">{t('settings.assistant.secretHint')}</p>
          <Field id="assistant-token-secret" label={t('settings.assistant.token')} value={secret}
            readOnly spellCheck={false} autoComplete="off" className="font-mono" />
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" onClick={() => void copy()}>{t('settings.assistant.copy')}</Button>
            <button type="button" className="min-h-10 px-2 text-sm text-slate-300 underline" onClick={() => setSecret(undefined)}>
              {t('settings.assistant.hide')}
            </button>
            {copied && <span role="status" className="text-sm text-emerald-300">{t('settings.assistant.copied')}</span>}
          </div>
        </div>
      )}
      {tokens.isPending && <Spinner />}
      {tokens.data && tokens.data.tokens.length > 0 && (
        <ul className="space-y-2">
          {tokens.data.tokens.map((token) => (
            <li key={token.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-800 p-2 text-sm">
              <div className="min-w-0">
                <p className="font-medium break-words text-slate-100">{token.label}</p>
                <p className="text-xs text-slate-400">
                  {t(token.access === 'write' ? 'settings.assistant.write' : 'settings.assistant.read')}
                  {' · '}
                  {t('settings.assistant.expires', { date: new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(token.expiresAt)) })}
                </p>
              </div>
              <button type="button" disabled={revoke.isPending} onClick={() => revoke.mutate(token.id)}
                aria-label={t('settings.assistant.revokeNamed', { name: token.label })}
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
