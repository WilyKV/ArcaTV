import { useState, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { Spinner } from '../../components/ui/Spinner.js';
import { useAuth } from '../../context/AuthContext.js';
import { ApiError } from '../../lib/api/errors.js';
import { useRedeemReferral, useReferralStatus } from './hooks/use-referral.js';

/**
 * Referral ("parrainage") panel: shows the caller's shareable code + how many
 * people they've referred, and — if they haven't redeemed one yet — an input to
 * enter a friend's code. CLOUD-ONLY: renders nothing for non-cloud accounts.
 */
export function ReferralCard(): JSX.Element | null {
  const { t } = useTranslation();
  const { user } = useAuth();
  const cloudEnabled = user?.cloudEnabled === true;

  const statusQuery = useReferralStatus({ enabled: cloudEnabled });
  const redeem = useRedeemReferral();
  const [codeInput, setCodeInput] = useState('');
  const [copied, setCopied] = useState(false);

  if (!cloudEnabled) return null;

  const status = statusQuery.data;

  const handleCopy = (): void => {
    if (status === undefined) return;
    void navigator.clipboard?.writeText(status.code).then(
      () => {
        setCopied(true);
        globalThis.setTimeout(() => setCopied(false), 2000);
      },
      () => undefined,
    );
  };

  const redeemErrorKey = ((): string | null => {
    if (!redeem.isError) return null;
    const code = redeem.error instanceof ApiError ? redeem.error.code : null;
    if (code === 'REFERRAL_CODE_NOT_FOUND') return 'referral.errors.notFound';
    if (code === 'REFERRAL_SELF') return 'referral.errors.self';
    if (code === 'REFERRAL_ALREADY_SET') return 'referral.errors.already';
    return 'errors.generic';
  })();

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-slate-900/40 p-4">
      <h2 className="text-lg font-semibold text-slate-100">{t('referral.title')}</h2>
      <p className="text-sm text-slate-400">{t('referral.intro')}</p>

      {statusQuery.isPending && <Spinner />}
      {statusQuery.isError && <p className="text-sm text-rose-400">{t('errors.generic')}</p>}

      {status !== undefined && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <code className="rounded-md border border-slate-700 bg-slate-950/60 px-3 py-2 font-mono text-base tracking-widest text-slate-100">
              {status.code}
            </code>
            <button
              type="button"
              onClick={handleCopy}
              className="rounded-md border border-slate-700 px-3 py-2 text-sm text-slate-200 hover:bg-slate-800"
            >
              {copied ? t('referral.copied') : t('referral.copy')}
            </button>
          </div>

          <p className="text-sm text-slate-300">{t('referral.referredCount', { count: status.referredCount })}</p>

          {!status.hasReferrer && (
            <form
              className="flex flex-col gap-2 border-t border-slate-800 pt-3"
              onSubmit={(event) => {
                event.preventDefault();
                const code = codeInput.trim();
                if (code.length > 0 && !redeem.isPending) {
                  redeem.mutate(code, { onSuccess: () => setCodeInput('') });
                }
              }}
            >
              <label htmlFor="referral-code" className="text-sm text-slate-300">
                {t('referral.redeemLabel')}
              </label>
              <div className="flex gap-2">
                <input
                  id="referral-code"
                  value={codeInput}
                  onChange={(event) => setCodeInput(event.target.value)}
                  placeholder={t('referral.redeemPlaceholder')}
                  className="flex-1 rounded-md border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={codeInput.trim().length === 0 || redeem.isPending}
                  className="rounded-md bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {t('referral.redeem')}
                </button>
              </div>
              {redeemErrorKey !== null && <p className="text-xs text-rose-400">{t(redeemErrorKey)}</p>}
              {redeem.isSuccess && <p className="text-xs text-emerald-400">{t('referral.redeemed')}</p>}
            </form>
          )}
        </>
      )}
    </section>
  );
}
