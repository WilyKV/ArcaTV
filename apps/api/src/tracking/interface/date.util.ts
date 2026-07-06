/** `YYYY-MM-DD` — the wire shape `nextEpisodeSummarySchema.airDate` expects. */
export function toDateOnlyString(value: Date | null): string | null {
  return value === null ? null : value.toISOString().slice(0, 10);
}
