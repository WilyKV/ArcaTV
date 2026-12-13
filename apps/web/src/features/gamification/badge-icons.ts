import type { BadgeMetric } from '@arcatv/shared';

/** Emoji icon per badge metric — shared by the badges grid and the celebration popup. */
export const BADGE_METRIC_ICON: Record<BadgeMetric, string> = {
  episodes: '📺',
  movies: '🎬',
  shows: '🗂️',
  hours: '⏱️',
  ratings: '⭐',
  comments: '💬',
  level: '🏆',
  referrals: '🤝',
};
