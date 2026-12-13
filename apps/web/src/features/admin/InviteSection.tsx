import { useMutation } from '@tanstack/react-query';
import { useState, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '../../components/ui/Button.js';
import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { Field } from '../../components/ui/Field.js';
import { issueInvitation } from '../../lib/api/endpoints/admin.api.js';

export function InviteSection(): JSX.Element {
  const { t } = useTranslation();
  const [email, setEmail] = useState('');
  const mutation = useMutation({ mutationFn: (address: string) => issueInvitation(address) });
  const invitationUrl = mutation.data === undefined
    ? undefined
    : new URL(`/register?invitation=${mutation.data.token}`, window.location.origin).href;

  return (
    <section className="space-y-4 rounded-lg border border-slate-800 bg-slate-900/50 p-4">
      <h2 className="text-lg font-semibold text-slate-100">{t('admin.invite.title')}</h2>
      <p className="text-sm text-slate-300">{t('admin.invite.hint')}</p>
      <form className="flex flex-col items-start gap-3 sm:flex-row sm:items-end" onSubmit={(event) => {
        event.preventDefault();
        mutation.mutate(email.trim());
      }}>
        <Field
          id="admin-invite-email"
          label={t('auth.register.emailLabel')}
          type="email"
          required
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            mutation.reset();
          }}
          disabled={mutation.isPending}
        />
        <Button type="submit" isLoading={mutation.isPending}>{t('admin.invite.generate')}</Button>
      </form>
      {mutation.isError && <ErrorBanner message={t('admin.invite.error')} />}
      {invitationUrl !== undefined && (
        <Field
          id="admin-invite-url"
          label={t('admin.invite.share')}
          value={invitationUrl}
          readOnly
          onFocus={(event) => event.target.select()}
        />
      )}
    </section>
  );
}
