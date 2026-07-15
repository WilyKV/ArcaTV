import { describe, expect, it } from 'vitest';

import {
  MAX_COMMENT_BODY_LENGTH,
  commentByTargetQuerySchema,
  commentIdParamSchema,
  commentMediaTypeSchema,
  commentResponseSchema,
  upsertCommentSchema,
} from '../src/contracts/comments.contract.js';
import { CommentErrorCode, commentErrorCodeSchema } from '../src/enums/comment-error-code.enum.js';

const VALID_UUID = '018f5e3a-9c3e-7c3a-9c3e-9c3e9c3e9c3e';

describe('commentMediaTypeSchema', () => {
  it.each(['show', 'movie'])('accepts "%s"', (value) => {
    expect(commentMediaTypeSchema.safeParse(value).success).toBe(true);
  });

  it('rejects season/episode (not comment targets) and the upper-case enum', () => {
    expect(commentMediaTypeSchema.safeParse('season').success).toBe(false);
    expect(commentMediaTypeSchema.safeParse('SHOW').success).toBe(false);
  });
});

describe('upsertCommentSchema', () => {
  it('accepts a valid body', () => {
    expect(
      upsertCommentSchema.safeParse({ mediaType: 'show', tmdbId: 1399, body: 'Great' }).success,
    ).toBe(true);
  });

  it('trims and rejects an empty/whitespace body', () => {
    expect(upsertCommentSchema.safeParse({ mediaType: 'movie', tmdbId: 550, body: '   ' }).success).toBe(false);
  });

  it('rejects a body over the max length', () => {
    const tooLong = 'x'.repeat(MAX_COMMENT_BODY_LENGTH + 1);
    expect(upsertCommentSchema.safeParse({ mediaType: 'movie', tmdbId: 550, body: tooLong }).success).toBe(false);
  });

  it('rejects an unknown extra field (strict) — e.g. a smuggled userId', () => {
    expect(
      upsertCommentSchema.safeParse({ mediaType: 'show', tmdbId: 1, body: 'x', userId: 'u1' }).success,
    ).toBe(false);
  });
});

describe('commentByTargetQuerySchema', () => {
  it('coerces the string tmdbId from the query string', () => {
    const parsed = commentByTargetQuerySchema.safeParse({ mediaType: 'show', tmdbId: '1399' });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.tmdbId).toBe(1399);
    }
  });
});

describe('commentResponseSchema', () => {
  it('accepts a full response shape', () => {
    expect(
      commentResponseSchema.safeParse({
        id: VALID_UUID,
        mediaType: 'movie',
        tmdbId: 603,
        body: 'note',
        createdAt: '2026-07-14T12:00:00.000Z',
        updatedAt: '2026-07-14T12:00:00.000Z',
      }).success,
    ).toBe(true);
  });
});

describe('commentIdParamSchema', () => {
  it('rejects a non-uuid id', () => {
    expect(commentIdParamSchema.safeParse({ commentId: 'not-a-uuid' }).success).toBe(false);
  });
});

describe('commentErrorCodeSchema', () => {
  it('accepts COMMENT_NOT_FOUND', () => {
    expect(commentErrorCodeSchema.safeParse(CommentErrorCode.COMMENT_NOT_FOUND).success).toBe(true);
  });
});
