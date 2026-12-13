import { describe, expect, it, jest } from '@jest/globals';

import type { CommentRepositoryPort } from '../ports/comment-repository.port.js';
import { CountCommentsUseCase } from './count-comments.use-case.js';

describe('CountCommentsUseCase', () => {
  it('returns the repository count for the caller', async () => {
    const countByUser = jest.fn<CommentRepositoryPort['countByUser']>().mockResolvedValue(4);
    const useCase = new CountCommentsUseCase({ commentRepository: { countByUser } });

    await expect(useCase.execute('u1')).resolves.toBe(4);
    expect(countByUser).toHaveBeenCalledWith('u1');
  });
});
