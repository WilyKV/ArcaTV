import { CommentNotFoundError } from '../../domain/errors.js';
import type { CommentRepositoryPort } from '../ports/comment-repository.port.js';

/**
 * Backs `DELETE /api/v1/comments/:commentId`. Ownership is asserted before the
 * delete: `findById` is userId-scoped (ADR-0009 defense in depth), so a
 * comment owned by another user surfaces as `CommentNotFoundError` (404),
 * never a 403 (anti-enumeration).
 */
export interface DeleteCommentInput {
  userId: string;
  commentId: string;
}

export interface DeleteCommentUseCaseDeps {
  commentRepository: Pick<CommentRepositoryPort, 'findById' | 'delete'>;
}

export class DeleteCommentUseCase {
  constructor(private readonly deps: DeleteCommentUseCaseDeps) {}

  async execute(input: DeleteCommentInput): Promise<void> {
    const existing = await this.deps.commentRepository.findById(input.commentId, input.userId);
    if (existing === null) {
      throw new CommentNotFoundError();
    }
    await this.deps.commentRepository.delete(existing.id);
  }
}
