/**
 * Port for resolving a short (~30s) audio preview — a soundtrack/theme extract —
 * for a title, backing the blind test's audio mode. The provider is the only
 * thing that talks to an external music catalog; the use-case depends on this
 * structural interface + DI token, never on a concrete client (clean-arch
 * dependency rule, same as the catalog module's ports).
 *
 * A `null` result is the normal "no preview found" outcome (the player falls
 * back to the poster), NOT an error: audio is a best-effort enhancement, so a
 * provider failure also resolves to `null` rather than propagating a 5xx.
 */
export interface AudioPreview {
  /** A playable preview stream URL (https). */
  readonly previewUrl: string;
  readonly trackName: string | null;
  readonly artistName: string | null;
}

export interface AudioPreviewQueryInput {
  readonly title: string;
  readonly mediaType: 'show' | 'movie';
  readonly year?: number | undefined;
}

export interface AudioPreviewProviderPort {
  search(query: AudioPreviewQueryInput): Promise<AudioPreview | null>;
}

export const AUDIO_PREVIEW_PROVIDER = Symbol('AUDIO_PREVIEW_PROVIDER');
