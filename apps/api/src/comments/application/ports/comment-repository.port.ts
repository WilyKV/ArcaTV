import type { CommentMediaType } from '@arcatv/shared';

import type { CommentRecord } from '../comment-record.js';

/**
 * Persistence port for the `comments` module. Every method is scoped by
 * `userId` (ADR-0009 isolation): a cross-user lookup returns `null` at the
 * query level already. `upsertByTarget` is a real upsert keyed on the
 * `(userId, mediaType, tmdbId)` compound unique index — a comment explicitly
 * has an "update in place" concept (editing your note), so it never creates a
 * second row for the same target (ADR-0010).
 */
export interface CommentRepositoryPort {
  upsertByTarget(input: {
    userId: string;
    mediaType: CommentMediaType;
    tmdbId: number;
    body: string;
  }): Promise<{ record: CommentRecord; created: boolean }>;

  findByTarget(input: {
    userId: string;
    mediaType: CommentMediaType;
    tmdbId: number;
  }): Promise<CommentRecord | null>;

  findById(commentId: string, userId: string): Promise<CommentRecord | null>;

  countByUser(userId: string): Promise<number>;

  delete(commentId: string): Promise<void>;
}
