import { describe, expect, it, jest } from '@jest/globals';

import { CommentNotFoundError } from '../../domain/errors.js';
import type { CommentRepositoryPort } from '../ports/comment-repository.port.js';
import { DeleteCommentUseCase } from './delete-comment.use-case.js';

const NOW = new Date('2026-07-14T12:00:00.000Z');

describe('DeleteCommentUseCase', () => {
  it('deletes an owned comment', async () => {
    const findById = jest.fn<CommentRepositoryPort['findById']>().mockResolvedValue({
      id: 'c1',
      userId: 'u1',
      mediaType: 'show',
      tmdbId: 1399,
      body: 'note',
      createdAt: NOW,
      updatedAt: NOW,
    });
    const del = jest.fn<CommentRepositoryPort['delete']>().mockResolvedValue();
    const useCase = new DeleteCommentUseCase({ commentRepository: { findById, delete: del } });

    await useCase.execute({ userId: 'u1', commentId: 'c1' });

    expect(findById).toHaveBeenCalledWith('c1', 'u1');
    expect(del).toHaveBeenCalledWith('c1');
  });

  it('throws CommentNotFoundError (404) when the comment is absent or owned by another user', async () => {
    const findById = jest.fn<CommentRepositoryPort['findById']>().mockResolvedValue(null);
    const del = jest.fn<CommentRepositoryPort['delete']>().mockResolvedValue();
    const useCase = new DeleteCommentUseCase({ commentRepository: { findById, delete: del } });

    await expect(useCase.execute({ userId: 'u1', commentId: 'other' })).rejects.toBeInstanceOf(CommentNotFoundError);
    expect(del).not.toHaveBeenCalled();
  });
});
