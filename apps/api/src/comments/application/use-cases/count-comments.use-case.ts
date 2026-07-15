import type { CommentRepositoryPort } from '../ports/comment-repository.port.js';

/** Backs `GET /api/v1/comments/count` — how many comments the caller has written. */
export interface CountCommentsUseCaseDeps {
  commentRepository: Pick<CommentRepositoryPort, 'countByUser'>;
}

export class CountCommentsUseCase {
  constructor(private readonly deps: CountCommentsUseCaseDeps) {}

  async execute(userId: string): Promise<number> {
    return this.deps.commentRepository.countByUser(userId);
  }
}
