import { describe, expect, it, jest } from '@jest/globals';

import type { CommentRepositoryPort } from '../ports/comment-repository.port.js';
import { UpsertCommentUseCase } from './upsert-comment.use-case.js';

const NOW = new Date('2026-07-14T12:00:00.000Z');

describe('UpsertCommentUseCase', () => {
  it('creates a new comment and reports created=true', async () => {
    const upsertByTarget = jest.fn<CommentRepositoryPort['upsertByTarget']>().mockResolvedValue({
      record: {
        id: 'c1',
        userId: 'u1',
        mediaType: 'show',
        tmdbId: 1399,
        body: 'Great show',
        createdAt: NOW,
        updatedAt: NOW,
      },
      created: true,
    });
    const useCase = new UpsertCommentUseCase({ commentRepository: { upsertByTarget } });

    const result = await useCase.executeDetailed({ userId: 'u1', mediaType: 'show', tmdbId: 1399, body: 'Great show' });

    expect(result.created).toBe(true);
    expect(result.record.body).toBe('Great show');
    expect(upsertByTarget).toHaveBeenCalledWith({
      userId: 'u1',
      mediaType: 'show',
      tmdbId: 1399,
      body: 'Great show',
    });
  });

  it('updates an existing comment in place and reports created=false', async () => {
    const upsertByTarget = jest.fn<CommentRepositoryPort['upsertByTarget']>().mockResolvedValue({
      record: {
        id: 'c1',
        userId: 'u1',
        mediaType: 'movie',
        tmdbId: 550,
        body: 'edited',
        createdAt: NOW,
        updatedAt: NOW,
      },
      created: false,
    });
    const useCase = new UpsertCommentUseCase({ commentRepository: { upsertByTarget } });

    const result = await useCase.executeDetailed({ userId: 'u1', mediaType: 'movie', tmdbId: 550, body: 'edited' });

    expect(result.created).toBe(false);
    expect(result.record.body).toBe('edited');
  });
});
