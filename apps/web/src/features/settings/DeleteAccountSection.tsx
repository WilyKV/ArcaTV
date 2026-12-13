import { useState, type JSX } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { Button } from '../../components/ui/Button.js';
import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { Field } from '../../components/ui/Field.js';
import { useAuth } from '../../context/AuthContext.js';
import { deleteAccount } from '../../lib/api/endpoints/auth.api.js';
import { authErrorMessageKey } from '../../lib/errors/error-messages.js';

export function DeleteAccountSection({ userId, showTitle = true }: { userId: string; showTitle?: boolean }): JSX.Element {
  const { t } = useTranslation();
  const { logout } = useAuth();
  const [password, setPassword] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const deletion = useMutation({
    mutationFn: () => deleteAccount(password),
    onSuccess: async () => {
      try {
        for (let index = localStorage.length - 1; index >= 0; index -= 1) {
          const key = localStorage.key(index);
          if (key?.startsWith('arcatv:') && key.endsWith(`:${userId}`)) {
            localStorage.removeItem(key);
          }
        }
      } finally {
        await logout();
      }
    },
  });

  return (
    <section className="rounded-lg border border-red-800 bg-slate-900 p-4">
      {showTitle ? <h2 className="mb-3 font-semibold text-slate-100">{t('accountDeletion.title')}</h2> : null}
      <p className="mb-4 text-sm text-slate-300">{t('accountDeletion.description')}</p>
      <form className="flex flex-col gap-3" onSubmit={(event) => {
        event.preventDefault();
        if (confirmed) deletion.mutate();
      }}>
        <ErrorBanner message={deletion.isError ? t(authErrorMessageKey(deletion.error)) : undefined} />
        <Field id="delete-account-password" label={t('settings.twoFactor.currentPasswordLabel')} type="password"
          autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
        <label className="flex items-center gap-2 text-sm text-slate-200">
          <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} required />
          {t('accountDeletion.confirm')}
        </label>
        <Button type="submit" isLoading={deletion.isPending} disabled={!confirmed}>
          {t('accountDeletion.submit')}
        </Button>
      </form>
    </section>
  );
}
