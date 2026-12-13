import { useMutation } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useState, type FormEvent, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { loginRequestSchema } from '@arcatv/shared';

import { Button } from '../../components/ui/Button.js';
import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { Field } from '../../components/ui/Field.js';
import { useAuth } from '../../context/AuthContext.js';
import { ApiError } from '../../lib/api/errors.js';
import { authErrorMessageKey } from '../../lib/errors/error-messages.js';

interface LoginFieldErrors {
  readonly email?: string | undefined;
  readonly password?: string | undefined;
}

/**
 * Only surfaces the first invalid field (email, then password) rather than
 * every failing field at once: `Field` always renders its error inside a
 * `role="alert"` element, so flagging both at the same time would produce
 * two competing alerts instead of one clear, actionable message.
 */
function validateLoginForm(email: string, password: string): LoginFieldErrors {
  const result = loginRequestSchema.safeParse({ email, password });
  if (result.success) {
    return {};
  }

  const fieldErrors = result.error.flatten().fieldErrors;
  if (fieldErrors.email?.[0] !== undefined) {
    return { email: fieldErrors.email[0] };
  }
  return { password: fieldErrors.password?.[0] };
}

export function LoginPage(): JSX.Element {
  const { t } = useTranslation();
  const auth = useAuth();
  const navigate = useNavigate();
  const search = useSearch({ from: '/login' });

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totp, setTotp] = useState('');
  const [fieldErrors, setFieldErrors] = useState<LoginFieldErrors>({});

  const mutation = useMutation({
    mutationFn: () => (totp.length > 0 ? auth.login(email, password, totp) : auth.login(email, password)),
    onSuccess: () => {
      void navigate({ to: search.redirect ?? '/library' });
    },
  });

  // The server accepts the password first, then asks for the TOTP code
  // (TWO_FACTOR_REQUIRED) on a second submit; TWO_FACTOR_INVALID keeps the
  // code field visible after a wrong code.
  const errorCode = mutation.error instanceof ApiError ? mutation.error.code : undefined;
  const twoFactorStep = errorCode === 'TWO_FACTOR_REQUIRED' || errorCode === 'TWO_FACTOR_INVALID';

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const errors = validateLoginForm(email, password);
    setFieldErrors(errors);
    if (Object.values(errors).some((message) => message !== undefined)) {
      return;
    }
    mutation.mutate();
  }

  const bannerMessage = mutation.isError ? t(authErrorMessageKey(mutation.error)) : undefined;

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-slate-950 px-6 py-12 text-slate-100">
      <header className="w-full max-w-sm space-y-2 text-center">
        <p className="text-xl font-bold text-sky-300">ArcaTV</p>
        <h1 className="text-2xl font-semibold tracking-tight">{t('auth.login.title')}</h1>
        <p className="text-sm text-slate-300">{t('auth.login.intro')}</p>
      </header>

      <form onSubmit={handleSubmit} noValidate className="flex w-full max-w-sm flex-col gap-4">
        <ErrorBanner message={bannerMessage} />

        <Field
          id="email"
          label={t('auth.login.emailLabel')}
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={fieldErrors.email}
        />
        <Field
          id="password"
          label={t('auth.login.passwordLabel')}
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={fieldErrors.password}
        />

        {twoFactorStep ? (
          <Field
            id="totp"
            label={t('auth.login.totpLabel')}
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={totp}
            onChange={(event) => setTotp(event.target.value)}
          />
        ) : null}

        <Button type="submit" isLoading={mutation.isPending}>
          {t('auth.login.submit')}
        </Button>
      </form>

      <a href="/register" className="text-sm text-sky-400 hover:underline">
        {t('auth.login.registerLink')}
      </a>
      <footer className="flex flex-wrap justify-center gap-4 text-sm text-slate-300">
        <Link to="/" className="underline">{t('nav.home')}</Link>
        <Link to="/confidentialite" className="underline">{t('privacy.title')}</Link>
        <Link to="/supprimer-compte" className="underline">{t('accountDeletion.title')}</Link>
      </footer>
    </main>
  );
}
