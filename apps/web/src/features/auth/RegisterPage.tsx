import { useMutation } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState, type FormEvent, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { AuthErrorCode, registerRequestSchema, type RegisterRequest } from '@arcatv/shared';

import { Button } from '../../components/ui/Button.js';
import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { Field } from '../../components/ui/Field.js';
import { useAuth } from '../../context/AuthContext.js';
import { ApiError } from '../../lib/api/errors.js';
import { authErrorMessageKey } from '../../lib/errors/error-messages.js';

interface RegisterFieldErrors {
  readonly displayName?: string | undefined;
  readonly email?: string | undefined;
  readonly password?: string | undefined;
}

/**
 * Only surfaces the first invalid field (displayName, then email, then
 * password) rather than every failing field at once: `Field` always renders
 * its error inside a `role="alert"` element, so flagging several fields at
 * the same time would produce competing alerts instead of one clear,
 * actionable message.
 */
function validateRegisterForm(input: RegisterRequest): RegisterFieldErrors {
  const result = registerRequestSchema.safeParse(input);
  if (result.success) {
    return {};
  }

  const fieldErrors = result.error.flatten().fieldErrors;
  if (fieldErrors.displayName?.[0] !== undefined) {
    return { displayName: fieldErrors.displayName[0] };
  }
  if (fieldErrors.email?.[0] !== undefined) {
    return { email: fieldErrors.email[0] };
  }
  return { password: fieldErrors.password?.[0] };
}

function isEmailAlreadyExists(error: unknown): boolean {
  return error instanceof ApiError && error.code === AuthErrorCode.EMAIL_ALREADY_EXISTS;
}

export function RegisterPage({ invitation }: { readonly invitation?: string | undefined } = {}): JSX.Element {
  const { t } = useTranslation();
  const auth = useAuth();
  const navigate = useNavigate();

  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<RegisterFieldErrors>({});

  const mutation = useMutation({
    mutationFn: (input: RegisterRequest) => auth.register(input),
    onSuccess: () => {
      void navigate({ to: '/login' });
    },
    onError: (error: unknown) => {
      if (isEmailAlreadyExists(error)) {
        setFieldErrors({ email: t(authErrorMessageKey(error)) });
      }
    },
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const input: RegisterRequest = { displayName, email, password, ...(invitation === undefined ? {} : { invitation }) };
    const errors = validateRegisterForm(input);
    setFieldErrors(errors);
    if (Object.values(errors).some((message) => message !== undefined)) {
      return;
    }
    mutation.mutate(input);
  }

  const bannerMessage =
    mutation.isError && !isEmailAlreadyExists(mutation.error) ? t(authErrorMessageKey(mutation.error)) : undefined;

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-slate-950 px-6 py-12 text-slate-100">
      <h1 className="text-2xl font-semibold tracking-tight">{t('auth.register.title')}</h1>
      {invitation !== undefined && <p className="text-sm text-slate-300">{t('auth.register.invitationHint')}</p>}

      <form onSubmit={handleSubmit} noValidate className="flex w-full max-w-sm flex-col gap-4">
        <ErrorBanner message={bannerMessage} />

        <Field
          id="displayName"
          label={t('auth.register.displayNameLabel')}
          autoComplete="name"
          value={displayName}
          onChange={(event) => setDisplayName(event.target.value)}
          error={fieldErrors.displayName}
        />
        <Field
          id="email"
          label={t('auth.register.emailLabel')}
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={fieldErrors.email}
        />
        <Field
          id="password"
          label={t('auth.register.passwordLabel')}
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={fieldErrors.password}
        />

        <Button type="submit" isLoading={mutation.isPending}>
          {t('auth.register.submit')}
        </Button>
      </form>

      <a href="/login" className="text-sm text-sky-400 hover:underline">
        {t('auth.register.loginLink')}
      </a>
    </main>
  );
}
