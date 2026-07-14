import { describe, expect, it, jest } from '@jest/globals';

import { CommentNotFoundError } from '../../domain/errors.js';
import type { CommentRepositoryPort } from '../ports/comment-repository.port.js';
import { GetCommentByTargetUseCase } from './get-comment-by-target.use-case.js';

const NOW = new Date('2026-07-14T12:00:00.000Z');

describe('GetCommentByTargetUseCase', () => {
  it('returns the caller comment for the target', async () => {
    const findByTarget = jest.fn<CommentRepositoryPort['findByTarget']>().mockResolvedValue({
      id: 'c1',
      userId: 'u1',
      mediaType: 'show',
      tmdbId: 1399,
      body: 'note',
      createdAt: NOW,
      updatedAt: NOW,
    });
    const useCase = new GetCommentByTargetUseCase({ commentRepository: { findByTarget } });

    const record = await useCase.execute({ userId: 'u1', mediaType: 'show', tmdbId: 1399 });

    expect(record.id).toBe('c1');
    expect(findByTarget).toHaveBeenCalledWith({ userId: 'u1', mediaType: 'show', tmdbId: 1399 });
  });

  it('throws CommentNotFoundError (404) when the caller has none', async () => {
    const findByTarget = jest.fn<CommentRepositoryPort['findByTarget']>().mockResolvedValue(null);
    const useCase = new GetCommentByTargetUseCase({ commentRepository: { findByTarget } });

    await expect(useCase.execute({ userId: 'u1', mediaType: 'movie', tmdbId: 550 })).rejects.toBeInstanceOf(
      CommentNotFoundError,
    );
  });
});
