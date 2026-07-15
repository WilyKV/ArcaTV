import type { CommentMediaType } from '@arcatv/shared';

/**
 * The application-layer shape of one persisted comment, decoupled from Prisma's
 * generated row type. `mediaType` is the wire-level lower-case discriminator
 * (`show`/`movie`) exactly as stored, so the controller can echo it back
 * without a mapping step.
 */
export interface CommentRecord {
  id: string;
  userId: string;
  mediaType: CommentMediaType;
  tmdbId: number;
  body: string;
  createdAt: Date;
  updatedAt: Date;
}
