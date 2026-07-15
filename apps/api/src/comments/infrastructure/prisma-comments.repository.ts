import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { CommentMediaType } from '@arcatv/shared';

import type { PrismaService } from '../../common/prisma/prisma.service.js';
import type { CommentRecord } from '../application/comment-record.js';
import type { CommentRepositoryPort } from '../application/ports/comment-repository.port.js';

type CommentRow = Prisma.CommentGetPayload<Record<string, never>>;

/**
 * `media_type` is persisted as a free-text column (`String`), but the only
 * values ever written come from `commentMediaTypeSchema` (`show`/`movie`) via
 * the validated DTO — so narrowing the stored string back to `CommentMediaType`
 * on read is sound. (Same pattern the profile module uses for its banner
 * media-type column.)
 */
function toCommentRecord(row: CommentRow): CommentRecord {
  return {
    id: row.id,
    userId: row.userId,
    mediaType: row.mediaType as CommentMediaType,
    tmdbId: row.tmdbId,
    body: row.body,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

@Injectable()
export class PrismaCommentsRepository implements CommentRepositoryPort {
  constructor(private readonly prisma: PrismaService) {}

  async upsertByTarget(input: {
    userId: string;
    mediaType: CommentMediaType;
    tmdbId: number;
    body: string;
  }): Promise<{ record: CommentRecord; created: boolean }> {
    const where = {
      userId_mediaType_tmdbId: { userId: input.userId, mediaType: input.mediaType, tmdbId: input.tmdbId },
    };
    const existing = await this.prisma.comment.findUnique({ where });
    const row = await this.prisma.comment.upsert({
      where,
      create: { userId: input.userId, mediaType: input.mediaType, tmdbId: input.tmdbId, body: input.body },
      update: { body: input.body },
    });
    return { record: toCommentRecord(row), created: existing === null };
  }

  async findByTarget(input: {
    userId: string;
    mediaType: CommentMediaType;
    tmdbId: number;
  }): Promise<CommentRecord | null> {
    const row = await this.prisma.comment.findUnique({
      where: {
        userId_mediaType_tmdbId: { userId: input.userId, mediaType: input.mediaType, tmdbId: input.tmdbId },
      },
    });
    return row === null ? null : toCommentRecord(row);
  }

  /**
   * ADR-0009 layer-3 defense in depth: scoped by `userId` directly in the
   * `where` clause so a cross-user lookup returns `null` at the query level.
   */
  async findById(commentId: string, userId: string): Promise<CommentRecord | null> {
    const row = await this.prisma.comment.findUnique({ where: { id: commentId, userId } });
    return row === null ? null : toCommentRecord(row);
  }

  async countByUser(userId: string): Promise<number> {
    return this.prisma.comment.count({ where: { userId } });
  }

  async delete(commentId: string): Promise<void> {
    await this.prisma.comment.delete({ where: { id: commentId } });
  }
}
