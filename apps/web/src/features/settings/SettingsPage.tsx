import { useState, type FormEvent, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { passwordSchema } from '@arcatv/shared';

import { Button } from '../../components/ui/Button.js';
import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { Field } from '../../components/ui/Field.js';
import { useAuth } from '../../context/AuthContext.js';
import { authErrorMessageKey } from '../../lib/errors/error-messages.js';
import { useChangePassword } from './hooks/use-change-password.js';

/**
 * Account settings: an explanation of where the user's data lives (Local-First
 * vs cloud), and self-service security actions (password change; 2FA when the
 * user is cloud-backed). Kept as one page so "modifier son profil" has a single
 * predictable home, linked from the More tab.
 */
export function SettingsPage(): JSX.Element {
  const { t } = useTranslation();
  const { user } = useAuth();
  const cloud = user?.cloudEnabled === true;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <h1 className="text-xl font-semibold text-slate-100">{t('settings.title')}</h1>
      <StorageNotice cloud={cloud} />
      <ChangePasswordSection />
      <TwoFactorSection enabled={user?.twoFactorEnabled === true} />
    </div>
  );
}

function StorageNotice({ cloud }: { cloud: boolean }): JSX.Element {
  const { t } = useTranslation();
  return (
    <section
      className={`rounded-lg border p-4 text-sm ${cloud ? 'border-sky-800 bg-sky-950/40 text-sky-100' : 'border-amber-800 bg-amber-950/40 text-amber-100'}`}
    >
      <h2 className="mb-1 font-semibold">{t(cloud ? 'settings.storage.cloudTitle' : 'settings.storage.localTitle')}</h2>
      <p>{t(cloud ? 'settings.storage.cloudBody' : 'settings.storage.localBody')}</p>
    </section>
  );
}

function ChangePasswordSection(): JSX.Element {
  const { t } = useTranslation();
  const mutation = useChangePassword();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setFieldError(undefined);
    if (currentPassword.length === 0) {
      setFieldError(t('settings.password.errorCurrentRequired'));
      return;
    }
    if (!passwordSchema.safeParse(newPassword).success) {
      setFieldError(t('settings.password.errorWeak'));
      return;
    }
    if (newPassword !== confirmPassword) {
      setFieldError(t('settings.password.errorMismatch'));
      return;
    }
    mutation.mutate(
      { currentPassword, newPassword },
      {
        onSuccess: () => {
          setCurrentPassword('');
          setNewPassword('');
          setConfirmPassword('');
        },
      },
    );
  }

  const bannerMessage = fieldError ?? (mutation.isError ? t(authErrorMessageKey(mutation.error)) : undefined);

  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900/40 p-4">
      <h2 className="mb-3 font-semibold text-slate-100">{t('settings.password.title')}</h2>
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        <ErrorBanner message={bannerMessage} />
        {mutation.isSuccess && !mutation.isPending ? (
          <p role="status" className="text-sm text-emerald-400">
            {t('settings.password.success')}
          </p>
        ) : null}
        <Field
          id="current-password"
          label={t('settings.password.currentLabel')}
          type="password"
          autoComplete="current-password"
          value={currentPassword}
          onChange={(event) => setCurrentPassword(event.target.value)}
        />
        <Field
          id="new-password"
          label={t('settings.password.newLabel')}
          type="password"
          autoComplete="new-password"
          value={newPassword}
          onChange={(event) => setNewPassword(event.target.value)}
        />
        <Field
          id="confirm-password"
          label={t('settings.password.confirmLabel')}
          type="password"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
        />
        <Button type="submit" isLoading={mutation.isPending}>
          {t('settings.password.submit')}
        </Button>
      </form>
    </section>
  );
}

function TwoFactorSection({ enabled }: { enabled: boolean }): JSX.Element {
  const { t } = useTranslation();
  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900/40 p-4">
      <h2 className="mb-1 font-semibold text-slate-100">{t('settings.twoFactor.title')}</h2>
      <p className="text-sm text-slate-400">
        {enabled ? t('settings.twoFactor.enabled') : t('settings.twoFactor.description')}
      </p>
    </section>
  );
}
