import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { availableMarathonCopyName, MAX_SHARED_MARATHON_ITEMS, sharedMarathonSchema, type MarathonShareStatus, type PublishMarathonShare, type SharedMarathon } from '@arcatv/shared';
import { Prisma } from '@prisma/client';

import { CloudAccessPolicy } from '../../account/domain/cloud-access-policy.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { MarathonShareCatalog } from './marathon-share-catalog.js';

@Injectable()
export class MarathonSharesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: MarathonShareCatalog,
    private readonly cloudAccess: CloudAccessPolicy,
  ) {}

  async status(userId: string, sourceId: string, withImages: boolean): Promise<MarathonShareStatus> {
    const share = await this.prisma.marathonShare.findUnique({
      where: { userId_sourceId: { userId, sourceId } }, select: { id: true, snapshot: withImages },
    });
    return {
      shareId: share?.id ?? null,
      ...(withImages ? { includesCover: share !== null && sharedMarathonSchema.parse(share.snapshot).coverImage !== undefined } : {}),
    };
  }

  async publish(userId: string, sourceId: string, input: PublishMarathonShare): Promise<{ shareId: string; includesCover: boolean }> {
    const source = input.source === 'cloud' ? await this.readOwnedSource(userId, sourceId, input.includeCover === true) : input;
    if (source.items.length > MAX_SHARED_MARATHON_ITEMS) throw new BadRequestException('Too many entries to share.');
    const cloudListId = input.source === 'cloud' ? sourceId : null;
    if (cloudListId === null && await this.prisma.list.findUnique({ where: { id: sourceId, userId }, select: { id: true } })) {
      throw new ConflictException('This marathon is synchronized.');
    }

    const { items, duration } = await this.catalog.resolve(source.items);
    const snapshot = sharedMarathonSchema.parse({
      name: source.name, description: source.description, items, duration,
      ...(source.coverImage != null ? { coverImage: source.coverImage } : {}),
    });
    const where = { userId_sourceId: { userId, sourceId } };
    try {
      const share = await this.prisma.marathonShare.upsert({
        where,
        create: { userId, sourceId, cloudListId, snapshot },
        update: { snapshot, cloudListId },
        select: { id: true },
      });
      return { shareId: share.id, includesCover: snapshot.coverImage !== undefined };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') throw new NotFoundException('Marathon not found.');
      throw error;
    }
  }

  async revoke(userId: string, sourceId: string): Promise<void> {
    await this.prisma.marathonShare.deleteMany({ where: { userId, sourceId } });
  }

  async read(shareId: string, withImages: boolean): Promise<SharedMarathon> {
    const { coverImage, ...snapshot } = await this.readSnapshot(shareId);
    // Older installed clients validate the original text-only response with a strict schema.
    if (!withImages) return snapshot;
    return {
      ...snapshot,
      items: await this.catalog.withPosters(snapshot.items),
      ...(coverImage === undefined ? {} : { coverImage }),
    };
  }

  private async readSnapshot(shareId: string): Promise<SharedMarathon> {
    const share = await this.prisma.marathonShare.findUnique({
      where: { id: shareId, owner: { deletedAt: null } },
      select: { snapshot: true },
    });
    if (!share) throw new NotFoundException('Shared marathon not found.');
    return sharedMarathonSchema.parse(share.snapshot);
  }

  async copy(userId: string, shareId: string): Promise<{ listId: string }> {
    const account = await this.prisma.user.findUnique({
      where: { id: userId, deletedAt: null }, select: { email: true, isAdmin: true },
    });
    if (!account || !this.cloudAccess.isCloudEnabled(account.email, account.isAdmin)) {
      throw new ForbiddenException('Copy this marathon to local storage.');
    }
    const snapshot = await this.readSnapshot(shareId);
    const where = { userId_copiedFromShareId: { userId, copiedFromShareId: shareId } };
    const existing = await this.prisma.list.findUnique({ where, select: { id: true } });
    if (existing) return { listId: existing.id };
    const { targets } = await this.catalog.resolve(snapshot.items);

    for (let attempt = 0; attempt < 3; attempt++) {
      const names = await this.prisma.list.findMany({ where: { userId }, select: { name: true } });
      try {
        const list = await this.prisma.list.create({
          data: {
            userId, copiedFromShareId: shareId,
            name: availableMarathonCopyName(snapshot.name, names.map(({ name }) => name)),
            description: snapshot.description,
            ...(snapshot.coverImage !== undefined ? { coverImage: snapshot.coverImage } : {}),
            ...(targets.length > 0 ? { items: { createMany: { data: targets.map((target, position) => ({ ...target, position })) } } } : {}),
          },
          select: { id: true },
        });
        return { listId: list.id };
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') throw error;
        const copy = await this.prisma.list.findUnique({ where, select: { id: true } });
        if (copy) return { listId: copy.id };
      }
    }
    throw new ConflictException('Unable to reserve a name for the copy.');
  }

  private async readOwnedSource(userId: string, id: string, includeCover: boolean) {
    const list = await this.prisma.list.findUnique({
      where: { id, userId },
      select: { name: true, description: true, coverImage: includeCover, items: {
        take: MAX_SHARED_MARATHON_ITEMS + 1,
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
        select: {
          show: { select: { tmdbId: true } },
          movie: { select: { tmdbId: true } },
          season: { select: { seasonNumber: true, show: { select: { tmdbId: true } } } },
        },
      } },
    });
    if (!list) throw new NotFoundException('Marathon not found.');
    return {
      name: list.name,
      description: list.description,
      coverImage: includeCover ? list.coverImage : null,
      items: list.items.map((item) => {
        if (item.movie) return { mediaType: 'movie' as const, tmdbId: item.movie.tmdbId };
        if (item.season) return { mediaType: 'show' as const, tmdbId: item.season.show.tmdbId, seasonNumber: item.season.seasonNumber };
        return { mediaType: 'show' as const, tmdbId: item.show!.tmdbId };
      }),
    };
  }
}
