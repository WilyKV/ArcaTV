import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { passwordSchema } from '@arcatv/shared';

import { Button } from '../../components/ui/Button.js';
import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { Field } from '../../components/ui/Field.js';
import { useAuth } from '../../context/AuthContext.js';
import { confirmTwoFactor, disableTwoFactor, enrollTwoFactor } from '../../lib/api/endpoints/auth.api.js';
import { authErrorMessageKey } from '../../lib/errors/error-messages.js';
import { AssistantAccessSection } from './AssistantAccessSection.js';
import { BackupSection } from './BackupSection.js';
import { DeleteAccountSection } from './DeleteAccountSection.js';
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
      <BackupSection showServerExport />
      {user?.cloudEnabled === true && <AssistantAccessSection userId={user.id} />}
      <ChangePasswordSection />
      <TwoFactorSection enabled={user?.twoFactorEnabled === true} />
      {user !== null ? <DeleteAccountSection userId={user.id} /> : null}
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
  const { logout } = useAuth();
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
          void logout();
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
      <h2 className="mb-3 font-semibold text-slate-100">{t('settings.twoFactor.title')}</h2>
      <EnableTwoFactor enabled={enabled} />
      {enabled ? <DisableTwoFactor /> : null}
    </section>
  );
}

function EnableTwoFactor({ enabled }: { enabled: boolean }): JSX.Element {
  const { t } = useTranslation();
  const { logout } = useAuth();
  const [enrollment, setEnrollment] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [code, setCode] = useState('');

  const [password, setPassword] = useState('');
  const [existingCode, setExistingCode] = useState('');
  const enroll = useMutation({
    mutationFn: () => enrollTwoFactor({ password, ...(enabled ? { totp: existingCode } : {}) }),
    onSuccess: (data) => {
      setEnrollment(data);
      setPassword('');
      setExistingCode('');
    },
  });
  const confirm = useMutation({
    mutationFn: () => confirmTwoFactor(code),
    onSuccess: () => logout(),
  });

  if (enrollment === null) {
    return (
      <form className="flex flex-col gap-3" onSubmit={(event) => {
        event.preventDefault();
        enroll.mutate();
      }}>
        <p className="text-sm text-slate-400">{t('settings.twoFactor.description')}</p>
        <ErrorBanner message={enroll.isError ? t(authErrorMessageKey(enroll.error)) : undefined} />
        <Field id="enroll-2fa-password" label={t('settings.twoFactor.currentPasswordLabel')} type="password"
          autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
        {enabled ? <Field id="enroll-2fa-code" label={t('settings.twoFactor.currentCodeLabel')}
          inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required
          value={existingCode} onChange={(event) => setExistingCode(event.target.value)} /> : null}
        <Button type="submit" isLoading={enroll.isPending}>
          {t(enabled ? 'settings.twoFactor.replace' : 'settings.twoFactor.enable')}
        </Button>
      </form>
    );
  }

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        confirm.mutate();
      }}
    >
      <p className="text-sm text-slate-400">{t('settings.twoFactor.scan')}</p>
      <div className="rounded border border-slate-700 bg-slate-950 p-3 text-sm">
        <div className="text-xs uppercase text-slate-500">{t('settings.twoFactor.secretLabel')}</div>
        <code className="break-all text-slate-200">{enrollment.secret}</code>
        <div className="mt-2 break-all text-xs text-slate-500">{enrollment.otpauthUri}</div>
      </div>
      <ErrorBanner message={confirm.isError ? t('settings.twoFactor.errorInvalidCode') : undefined} />
      <Field
        id="totp-confirm"
        label={t('settings.twoFactor.codeLabel')}
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        value={code}
        onChange={(event) => setCode(event.target.value)}
      />
      <Button type="submit" isLoading={confirm.isPending}>
        {t('settings.twoFactor.confirm')}
      </Button>
    </form>
  );
}

function DisableTwoFactor(): JSX.Element {
  const { t } = useTranslation();
  const { logout } = useAuth();
  const [password, setPassword] = useState('');
  const [totp, setTotp] = useState('');
  const disable = useMutation({
    mutationFn: () => disableTwoFactor(password, totp),
    onSuccess: () => logout(),
  });

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        disable.mutate();
      }}
    >
      <p className="text-sm text-emerald-400">{t('settings.twoFactor.enabled')}</p>
      <ErrorBanner message={disable.isError ? t('errors.auth.INVALID_CREDENTIALS') : undefined} />
      <Field
        id="disable-2fa-password"
        label={t('settings.twoFactor.currentPasswordLabel')}
        type="password"
        autoComplete="current-password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
      />
      <Field id="disable-2fa-code" label={t('settings.twoFactor.currentCodeLabel')} inputMode="numeric"
        autoComplete="one-time-code" pattern="[0-9]{6}" required
        value={totp} onChange={(event) => setTotp(event.target.value)} />
      <Button type="submit" isLoading={disable.isPending}>
        {t('settings.twoFactor.disable')}
      </Button>
    </form>
  );
}
