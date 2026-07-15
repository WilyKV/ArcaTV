import { useQuery } from '@tanstack/react-query';
import {
  evaluateBadges,
  evaluateDailyChallenges,
  levelForActivity,
  xpBreakdown,
  type BadgeStatus,
  type ChallengeStatus,
  type LevelProgress,
  type XpBreakdownEntry,
} from '@arcatv/shared';

import { getCommentsCount } from '../../../lib/api/endpoints/comments.api.js';
import { getRatingsCount } from '../../../lib/api/endpoints/ratings.storage.js';
import { getReferralStatus } from '../../../lib/api/endpoints/referrals.api.js';
import { getTodayActivity } from '../../../lib/api/endpoints/tracking.storage.js';
import { useStats } from '../../stats/hooks/use-stats.js';

export interface GamificationData {
  readonly level: LevelProgress;
  readonly badges: readonly BadgeStatus[];
  readonly earnedBadges: number;
  readonly challenges: readonly ChallengeStatus[];
  readonly breakdown: readonly XpBreakdownEntry[];
  readonly ratingsCount: number;
  readonly commentsCount: number;
}

/** `YYYY-MM-DD` for a Date in local time (matches the user's "today"). */
function localDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const NO_ACTIVITY = { episodesToday: 0, minutesToday: 0, moviesToday: 0 };

/**
 * Aggregates the gamification read-model from existing local/cloud data: watch
 * stats (level, XP breakdown, most badges), the on-device ratings count, and
 * today's watch points (daily challenges). Returns `null` until stats load.
 */
export function useGamification(): GamificationData | null {
  const stats = useStats();
  const ratingsCountQuery = useQuery({ queryKey: ['gamification', 'ratings-count'], queryFn: getRatingsCount });
  const todayActivityQuery = useQuery({ queryKey: ['gamification', 'today-activity'], queryFn: getTodayActivity });
  const commentsCountQuery = useQuery({ queryKey: ['gamification', 'comments-count'], queryFn: getCommentsCount });
  // Shares the ReferralCard's cache key so the referral status is fetched once.
  const referralQuery = useQuery({ queryKey: ['referrals', 'me'], queryFn: getReferralStatus });

  if (stats.data === undefined) return null;

  const ratingsCount = ratingsCountQuery.data ?? 0;
  const commentsCount = commentsCountQuery.data ?? 0;
  const referralsGiven = referralQuery.data?.referredCount ?? 0;
  const hasReferrer = referralQuery.data?.hasReferrer ?? false;
  const activity = {
    watchedEpisodeCount: stats.data.watchedEpisodeCount,
    watchedMovieCount: stats.data.watchedMovieCount,
    episodesRuntimeMinutes: stats.data.episodesRuntimeMinutes,
    moviesRuntimeMinutes: stats.data.moviesRuntimeMinutes,
    ratingsCount,
    commentsCount,
    referralsGiven,
    hasReferrer,
  };
  const level = levelForActivity(activity);
  const badges = evaluateBadges({
    ...activity,
    watchedShowCount: stats.data.watchedShowCount,
    level: level.level,
  });
  const challenges = evaluateDailyChallenges(localDateKey(new Date()), todayActivityQuery.data ?? NO_ACTIVITY);

  return {
    level,
    badges,
    earnedBadges: badges.filter((b) => b.earned).length,
    challenges,
    breakdown: xpBreakdown(activity),
    ratingsCount,
    commentsCount,
  };
}
