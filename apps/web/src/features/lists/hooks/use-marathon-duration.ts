import type { ListDuration } from '@arcatv/shared';
import { useTranslation } from 'react-i18next';

export function useMarathonDuration(duration: ListDuration | undefined): string | null {
  const { t } = useTranslation();
  if (!duration || duration.knownMinutes === 0) return null;

  const hours = Math.floor(duration.knownMinutes / 60);
  const minutes = duration.knownMinutes % 60;
  const label = t(hours === 0 ? 'lists.durationMinutes' : minutes === 0 ? 'lists.durationWholeHours' : 'lists.durationHours', { hours, minutes });
  return duration.partial ? t('lists.durationMinimum', { duration: label }) : label;
}
