import {
  levelForActivity,
  type FavoriteResponse,
  type LevelProgress,
  type LibraryItem,
  type ListResponse,
  type ProfileBanner,
  type ProfileResponse,
  type StatsResponse,
} from '@arcatv/shared';
import { useState, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { MediaCarousel, type MediaCarouselItem } from '../../components/ui/MediaCarousel.js';
import { Spinner } from '../../components/ui/Spinner.js';
import { useFavorites } from '../favorites/hooks/use-favorites.js';
import { useLibrary } from '../library/hooks/use-library.js';
import { useLists } from '../lists/hooks/use-lists.js';
import { formatWatchDuration } from '../stats/format-watch-duration.js';
import { useStats } from '../stats/hooks/use-stats.js';
import { Avatar } from '../gamification/Avatar.js';
import { BadgeCelebration } from '../gamification/BadgeCelebration.js';
import { GamificationSection } from '../gamification/GamificationSection.js';
import { ReferralCard } from '../referrals/ReferralCard.js';
import { useAvatar } from '../gamification/hooks/use-avatar.js';
import type { AvatarConfig } from '../gamification/avatar-config.js';
import { LevelRing } from './LevelRing.js';
import { ProfileEditForm } from './ProfileEditForm.js';
import { useProfile, useUpdateProfile } from './hooks/use-profile.js';

function showProgressPercent(show: LibraryItem): number | null {
  return show.progress.mediaType === 'show' ? show.progress.percent : null;
}

function toShowCarouselItem(show: LibraryItem): MediaCarouselItem {
  return {
    key: show.trackedItemId,
    href: `/shows/${show.tmdbId}`,
    title: show.title,
    posterPath: show.posterPath,
    progressPercent: showProgressPercent(show),
  };
}

function toMovieCarouselItem(movie: LibraryItem): MediaCarouselItem {
  return { key: movie.trackedItemId, href: `/movies/${movie.tmdbId}`, title: movie.title, posterPath: movie.posterPath };
}

function toFavoriteCarouselItem(favorite: FavoriteResponse): MediaCarouselItem {
  return {
    key: favorite.id,
    href: favorite.mediaType === 'show' ? `/shows/${favorite.tmdbId}` : `/movies/${favorite.tmdbId}`,
    title: favorite.title,
    posterPath: favorite.posterPath,
  };
}

/** Resolves the banner reference to a poster path from the user's media, if any. */
function resolveBannerPoster(
  banner: ProfileBanner | null,
  favorites: readonly FavoriteResponse[],
  shows: readonly LibraryItem[],
  movies: readonly LibraryItem[],
): string | null {
  if (banner === null) {
    return null;
  }
  const fav = favorites.find((f) => f.tmdbId === banner.tmdbId && f.mediaType === banner.mediaType);
  if (fav?.posterPath != null) {
    return fav.posterPath;
  }
  const pool = banner.mediaType === 'show' ? shows : movies;
  return pool.find((item) => item.tmdbId === banner.tmdbId)?.posterPath ?? null;
}

const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p/w780';

function ProfileHeader({
  profile,
  bannerPoster,
  level,
  avatarConfig,
  onEdit,
}: {
  readonly profile: ProfileResponse;
  readonly bannerPoster: string | null;
  readonly level: LevelProgress | null;
  readonly avatarConfig: AvatarConfig;
  readonly onEdit: () => void;
}): JSX.Element {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col gap-4">
      <div
        data-testid="profile-banner"
        className="h-32 w-full overflow-hidden rounded-lg bg-gradient-to-r from-sky-900 via-slate-800 to-slate-900 sm:h-44"
      >
        {bannerPoster !== null && (
          <img src={`${TMDB_IMAGE_BASE}${bannerPoster}`} alt="" className="h-full w-full object-cover" />
        )}
      </div>
      <div className="flex items-center gap-4">
        <Avatar config={avatarConfig} level={level?.level ?? 1} size={64} label={profile.displayName} />
        <div className="flex flex-1 items-center justify-between gap-4">
          <h1 className="text-xl font-semibold text-slate-100">{profile.displayName}</h1>
          <button
            type="button"
            onClick={onEdit}
            className="rounded-md border border-slate-700 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800"
          >
            {t('profile.editButton')}
          </button>
        </div>
      </div>
      {level !== null && <LevelRing progress={level} />}
    </div>
  );
}

function SocialCard({ label, value }: { readonly label: string; readonly value: number }): JSX.Element {
  return (
    <div role="group" aria-label={label} className="flex flex-col items-center gap-1 rounded-lg border border-slate-800 py-3">
      <span className="text-2xl font-semibold text-slate-100">{value}</span>
      <span className="text-xs text-slate-400">{label}</span>
    </div>
  );
}

function StatTile({ label, value }: { readonly label: string; readonly value: string }): JSX.Element {
  return (
    <div className="flex w-28 shrink-0 flex-col items-center gap-1 rounded-lg border border-slate-800 py-4">
      <span className="text-xl font-semibold text-slate-100">{value}</span>
      <span className="text-center text-xs text-slate-400">{label}</span>
    </div>
  );
}

function StatsCarousel({ stats }: { readonly stats: StatsResponse }): JSX.Element {
  const { t } = useTranslation();
  const duration = formatWatchDuration(stats.totalRuntimeMinutes);

  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold text-slate-100">{t('profile.sections.stats')}</h2>
      <div role="list" className="flex gap-3 overflow-x-auto pb-2">
        <div role="listitem">
          <StatTile label={t('stats.episodesWatched')} value={String(stats.watchedEpisodeCount)} />
        </div>
        <div role="listitem">
          <StatTile label={t('stats.showsWatched')} value={String(stats.watchedShowCount)} />
        </div>
        <div role="listitem">
          <StatTile label={t('stats.moviesWatched')} value={String(stats.watchedMovieCount)} />
        </div>
        <div role="listitem">
          <StatTile label={t('stats.months')} value={String(duration.months)} />
        </div>
        <div role="listitem">
          <StatTile label={t('stats.days')} value={String(duration.days)} />
        </div>
        <div role="listitem">
          <StatTile label={t('stats.hours')} value={String(duration.hours)} />
        </div>
      </div>
    </section>
  );
}

function ListsCarousel({ lists }: { readonly lists: readonly ListResponse[] }): JSX.Element {
  const { t } = useTranslation();

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-slate-100">{t('profile.sections.lists')}</h2>
        <a href="/lists" className="text-sm text-sky-400">
          {t('home.seeMore')}
        </a>
      </div>
      {lists.length === 0 ? (
        <p className="text-sm text-slate-400">{t('profile.emptyLists')}</p>
      ) : (
        <div role="list" className="flex gap-3 overflow-x-auto pb-2">
          {lists.map((list) => (
            <div key={list.id} role="listitem">
              <a
                href={`/lists/${list.id}`}
                className="flex h-24 w-40 shrink-0 flex-col justify-between rounded-lg border border-slate-800 p-3 hover:bg-slate-900"
              >
                <span className="line-clamp-2 text-sm font-medium text-slate-100">{list.name}</span>
                <span className="text-xs text-slate-400">{t('profile.listItemCount', { n: list.itemCount })}</span>
              </a>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/**
 * The user's rich profile page (default landing): banner + avatar/name/edit,
 * three social cards (following/followers/comments), then horizontally
 * scrollable rows of stats, lists, shows, favorite shows, movies and
 * favorite movies.
 */
export function ProfilePage(): JSX.Element {
  const { t } = useTranslation();
  const profileQuery = useProfile();
  const showsQuery = useLibrary({ mediaType: 'show' });
  const moviesQuery = useLibrary({ mediaType: 'movie' });
  const favoritesQuery = useFavorites();
  const statsQuery = useStats();
  const listsQuery = useLists();
  const updateProfile = useUpdateProfile();
  const { config: avatarConfig, setConfig: setAvatarConfig } = useAvatar();
  const [isEditing, setIsEditing] = useState(false);

  if (profileQuery.isPending) {
    return <Spinner />;
  }
  if (profileQuery.isError || profileQuery.data === undefined) {
    return <ErrorBanner message={t('errors.generic')} />;
  }

  const profile = profileQuery.data;
  const shows = showsQuery.data?.items ?? [];
  const movies = moviesQuery.data?.items ?? [];
  const favorites = favoritesQuery.data?.items ?? [];
  const favoriteShows = favorites.filter((f) => f.mediaType === 'show');
  const favoriteMovies = favorites.filter((f) => f.mediaType === 'movie');
  const bannerPoster = resolveBannerPoster(profile.banner, favorites, shows, movies);
  const level = statsQuery.data !== undefined ? levelForActivity(statsQuery.data) : null;

  return (
    <div className="flex flex-col gap-8">
      <BadgeCelebration />
      <ProfileHeader
        profile={profile}
        bannerPoster={bannerPoster}
        level={level}
        avatarConfig={avatarConfig}
        onEdit={() => setIsEditing(true)}
      />

      {isEditing && (
        <ProfileEditForm
          displayName={profile.displayName}
          banner={profile.banner}
          favorites={favorites}
          isSaving={updateProfile.isPending}
          avatarConfig={avatarConfig}
          avatarLevel={level?.level ?? 1}
          onAvatarChange={setAvatarConfig}
          onSubmit={(update) => {
            updateProfile.mutate(update, { onSuccess: () => setIsEditing(false) });
          }}
          onCancel={() => setIsEditing(false)}
        />
      )}

      <div className="grid grid-cols-3 gap-3">
        <SocialCard label={t('profile.stats.following')} value={profile.followingCount} />
        <SocialCard label={t('profile.stats.followers')} value={profile.followersCount} />
        <SocialCard label={t('profile.stats.comments')} value={profile.commentCount} />
      </div>

      {statsQuery.data !== undefined && <StatsCarousel stats={statsQuery.data} />}

      <GamificationSection />

      <ReferralCard />

      <ListsCarousel lists={listsQuery.data?.items ?? []} />

      <MediaCarousel
        title={t('profile.sections.shows')}
        items={shows.map(toShowCarouselItem)}
        seeMoreHref="/shows"
        seeMoreLabel={t('home.seeMore')}
      />
      <MediaCarousel
        title={t('profile.sections.favoriteShows')}
        items={favoriteShows.map(toFavoriteCarouselItem)}
        seeMoreHref="/favorites"
        seeMoreLabel={t('home.seeMore')}
      />
      <MediaCarousel
        title={t('profile.sections.movies')}
        items={movies.map(toMovieCarouselItem)}
        seeMoreHref="/movies"
        seeMoreLabel={t('home.seeMore')}
      />
      <MediaCarousel
        title={t('profile.sections.favoriteMovies')}
        items={favoriteMovies.map(toFavoriteCarouselItem)}
        seeMoreHref="/favorites"
        seeMoreLabel={t('home.seeMore')}
      />
    </div>
  );
}
