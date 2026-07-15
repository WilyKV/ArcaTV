import type { CommentMediaType } from '@arcatv/shared';

import type { CommentRecord } from '../comment-record.js';
import type { CommentRepositoryPort } from '../ports/comment-repository.port.js';

/**
 * Backs `POST /api/v1/comments` — an UPSERT of the caller's single comment on
 * one show/movie. Re-submitting for the same (user, mediaType, tmdbId) updates
 * the existing note in place (`created: false`), never a duplicate row
 * (ADR-0010). Unlike ratings' upsert, there is no catalog get-or-sync: a
 * comment targets a raw TMDB id and does not require the show/movie to be
 * cached first — the fiche the user is commenting from already resolved it.
 */
export interface UpsertCommentInput {
  userId: string;
  mediaType: CommentMediaType;
  tmdbId: number;
  body: string;
}

export interface UpsertCommentUseCaseDeps {
  commentRepository: Pick<CommentRepositoryPort, 'upsertByTarget'>;
}

export class UpsertCommentUseCase {
  constructor(private readonly deps: UpsertCommentUseCaseDeps) {}

  async executeDetailed(input: UpsertCommentInput): Promise<{ record: CommentRecord; created: boolean }> {
    return this.deps.commentRepository.upsertByTarget({
      userId: input.userId,
      mediaType: input.mediaType,
      tmdbId: input.tmdbId,
      body: input.body,
    });
  }
}
