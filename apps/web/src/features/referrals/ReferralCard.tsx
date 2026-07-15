import { useState, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { ApiError } from '../../lib/api/errors.js';
import { useRedeemReferral, useReferralStatus } from './hooks/use-referral.js';

/**
 * Discreet referral ("parrainage") entry: a single collapsed line by default;
 * clicking reveals the reward, the shareable code (copy), the referred count
 * and a redeem input. Available to every authenticated user. The status query
 * is only enabled once expanded, so it stays out of the way until asked for.
 */
export function ReferralCard(): JSX.Element {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const statusQuery = useReferralStatus({ enabled: expanded });
  const redeem = useRedeemReferral();
  const [codeInput, setCodeInput] = useState('');
  const [copied, setCopied] = useState(false);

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
    <section className="rounded-lg border border-slate-800/60 bg-slate-900/20 px-4 py-2">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
        className="flex w-full items-center justify-between gap-2 text-left text-sm text-slate-400 hover:text-slate-200"
      >
        <span>🤝 {t('referral.title')}</span>
        <span aria-hidden="true">{expanded ? '▲' : '▼'}</span>
      </button>

      {expanded && (
        <div className="mt-3 flex flex-col gap-3">
          <p className="text-sm text-slate-400">{t('referral.intro')}</p>
          <p className="rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-300">🎁 {t('referral.reward')}</p>

          {statusQuery.isPending && <p className="text-sm text-slate-500">{t('referral.loading')}</p>}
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
        </div>
      )}
    </section>
  );
}
