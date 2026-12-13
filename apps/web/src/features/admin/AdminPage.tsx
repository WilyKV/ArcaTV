import { useState, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import type { AdminOverviewResponse, AdminUser } from '@arcatv/shared';

import { Button } from '../../components/ui/Button.js';
import { Field } from '../../components/ui/Field.js';
import { useAuth } from '../../context/AuthContext.js';
import { useDebouncedValue } from '../../lib/hooks/use-debounced-value.js';
import { AdminAvatarsSection } from './AdminAvatarsSection.js';
import { InviteSection } from './InviteSection.js';
import { useAdminOverview, useAdminUsers, useSetUserAdmin } from './hooks/use-admin.js';

/**
 * Admin dashboard: platform-wide counters + a searchable, paginated user
 * directory with inline promote/demote. Access is enforced server-side (403);
 * this component also gates on the client for a clean UX.
 */
export function AdminPage(): JSX.Element {
  const { t } = useTranslation();
  const { user } = useAuth();

  if (user?.isAdmin !== true) {
    return <p className="text-slate-300">{t('admin.forbidden')}</p>;
  }

  return (
    <div className="flex flex-col gap-8">
      <h1 className="text-2xl font-semibold text-slate-100">{t('admin.title')}</h1>
      <InviteSection />
      <OverviewSection />
      <UsersSection currentUserId={user.id} />
      <AdminAvatarsSection />
    </div>
  );
}

function StatTile({ label, value }: { label: string; value: number }): JSX.Element {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-4">
      <div className="text-2xl font-semibold text-slate-100">{value.toLocaleString()}</div>
      <div className="text-xs uppercase tracking-wide text-slate-400">{label}</div>
    </div>
  );
}

function OverviewGroup({ title, tiles }: { title: string; tiles: { label: string; value: number }[] }): JSX.Element {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">{title}</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {tiles.map((tile) => (
          <StatTile key={tile.label} label={tile.label} value={tile.value} />
        ))}
      </div>
    </section>
  );
}

function OverviewSection(): JSX.Element {
  const { t } = useTranslation();
  const query = useAdminOverview();

  if (query.isPending) return <p className="text-slate-400">{t('admin.loading')}</p>;
  if (query.isError || query.data === undefined) return <p className="text-rose-400">{t('admin.error')}</p>;

  const o: AdminOverviewResponse = query.data;
  return (
    <div className="flex flex-col gap-6">
      <OverviewGroup
        title={t('admin.overview.users')}
        tiles={[
          { label: t('admin.overview.usersTotal'), value: o.users.total },
          { label: t('admin.overview.usersActive'), value: o.users.active },
          { label: t('admin.overview.usersAdmins'), value: o.users.admins },
          { label: t('admin.overview.users2fa'), value: o.users.withTwoFactor },
          { label: t('admin.overview.usersNew'), value: o.users.newLast30Days },
          { label: t('admin.overview.usersDeleted'), value: o.users.deleted },
        ]}
      />
      <OverviewGroup
        title={t('admin.overview.content')}
        tiles={[
          { label: t('admin.overview.trackedItems'), value: o.content.trackedItems },
          { label: t('admin.overview.episodeWatches'), value: o.content.episodeWatches },
          { label: t('admin.overview.ratings'), value: o.content.ratings },
          { label: t('admin.overview.lists'), value: o.content.lists },
          { label: t('admin.overview.favorites'), value: o.content.favorites },
        ]}
      />
      <OverviewGroup
        title={t('admin.overview.imports')}
        tiles={[
          { label: t('admin.overview.importsTotal'), value: o.imports.total },
          { label: t('admin.overview.importsCompleted'), value: o.imports.completed },
          { label: t('admin.overview.importsErrors'), value: o.imports.completedWithErrors },
          { label: t('admin.overview.importsPending'), value: o.imports.pending },
          { label: t('admin.overview.importsProcessing'), value: o.imports.processing },
          { label: t('admin.overview.importsFailed'), value: o.imports.failed },
        ]}
      />
    </div>
  );
}

function UsersSection({ currentUserId }: { currentUserId: string }): JSX.Element {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const debouncedSearch = useDebouncedValue(search, 300);
  const query = useAdminUsers(debouncedSearch, page);

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">{t('admin.users.title')}</h2>
      <Field
        id="admin-user-search"
        label={t('admin.users.search')}
        type="search"
        value={search}
        onChange={(event) => {
          setSearch(event.target.value);
          setPage(1);
        }}
      />

      {query.isPending ? <p className="text-slate-400">{t('admin.loading')}</p> : null}
      {query.isError ? <p className="text-rose-400">{t('admin.error')}</p> : null}

      {query.data !== undefined ? (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-left text-slate-400">
                  <th className="py-2 pr-4">{t('admin.users.colUser')}</th>
                  <th className="py-2 pr-4">{t('admin.users.colContent')}</th>
                  <th className="py-2 pr-4">2FA</th>
                  <th className="py-2 pr-4">{t('admin.users.colRole')}</th>
                  <th className="py-2">{t('admin.users.colActions')}</th>
                </tr>
              </thead>
              <tbody>
                {query.data.items.map((adminUser) => (
                  <UserRow key={adminUser.id} user={adminUser} isSelf={adminUser.id === currentUserId} />
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between text-sm text-slate-400">
            <span>{t('admin.users.total', { count: query.data.totalItems })}</span>
            <div className="flex items-center gap-2">
              <Button type="button" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1}>
                {t('admin.users.prev')}
              </Button>
              <span>
                {page} / {Math.max(1, query.data.totalPages)}
              </span>
              <Button
                type="button"
                onClick={() => setPage((p) => p + 1)}
                disabled={page >= query.data.totalPages}
              >
                {t('admin.users.next')}
              </Button>
            </div>
          </div>
        </>
      ) : null}
    </section>
  );
}

function UserRow({ user, isSelf }: { user: AdminUser; isSelf: boolean }): JSX.Element {
  const { t } = useTranslation();
  const mutation = useSetUserAdmin();

  return (
    <tr className="border-b border-slate-900">
      <td className="py-2 pr-4">
        <div className="font-medium text-slate-100">{user.displayName}</div>
        <div className="text-xs text-slate-500">{user.email}</div>
        {user.deletedAt !== null ? <span className="text-xs text-rose-400">{t('admin.users.deleted')}</span> : null}
      </td>
      <td className="py-2 pr-4 text-slate-300">
        {user.counts.trackedItems + user.counts.ratings + user.counts.lists + user.counts.favorites}
      </td>
      <td className="py-2 pr-4 text-slate-300">{user.twoFactorEnabled ? '✓' : '—'}</td>
      <td className="py-2 pr-4">
        {user.isAdmin ? (
          <span className="rounded bg-sky-900 px-2 py-0.5 text-xs text-sky-200">{t('admin.users.roleAdmin')}</span>
        ) : (
          <span className="text-xs text-slate-400">{t('admin.users.roleUser')}</span>
        )}
      </td>
      <td className="py-2">
        <Button
          type="button"
          isLoading={mutation.isPending}
          disabled={isSelf || user.deletedAt !== null}
          onClick={() => mutation.mutate({ userId: user.id, isAdmin: !user.isAdmin })}
        >
          {user.isAdmin ? t('admin.users.demote') : t('admin.users.promote')}
        </Button>
      </td>
    </tr>
  );
}
