import type { CommentMediaType } from '@arcatv/shared';

import { CommentNotFoundError } from '../../domain/errors.js';
import type { CommentRecord } from '../comment-record.js';
import type { CommentRepositoryPort } from '../ports/comment-repository.port.js';

/**
 * Backs `GET /api/v1/comments/by-target?mediaType&tmdbId`. Read-only.
 *
 * DECISION (ADR-0009 uniform-404): always either returns the record or throws
 * `CommentNotFoundError` (404) — never a bare `null`-body 200. A caller with
 * no comment for that target yet is indistinguishable from one querying a
 * target owned by another user.
 */
export interface GetCommentByTargetInput {
  userId: string;
  mediaType: CommentMediaType;
  tmdbId: number;
}

export interface GetCommentByTargetUseCaseDeps {
  commentRepository: Pick<CommentRepositoryPort, 'findByTarget'>;
}

export class GetCommentByTargetUseCase {
  constructor(private readonly deps: GetCommentByTargetUseCaseDeps) {}

  async execute(input: GetCommentByTargetInput): Promise<CommentRecord> {
    const record = await this.deps.commentRepository.findByTarget({
      userId: input.userId,
      mediaType: input.mediaType,
      tmdbId: input.tmdbId,
    });
    if (record === null) {
      throw new CommentNotFoundError();
    }
    return record;
  }
}
