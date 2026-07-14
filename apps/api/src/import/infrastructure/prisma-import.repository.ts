import { Injectable } from '@nestjs/common';
import type { ImportJob, Prisma } from '@prisma/client';

import type { PrismaService } from '../../common/prisma/prisma.service.js';
import type {
  CreateImportJobInput,
  FinalizeImportJobInput,
  ImportJobRecord,
  ImportJobRepositoryPort,
} from '../application/ports/import-job-repository.port.js';
import type {
  ImportRecordRepositoryPort,
  ImportRecordRow,
  ImportRecordStatus,
} from '../application/ports/import-record-repository.port.js';

function toImportJobRecord(row: ImportJob): ImportJobRecord {
  return {
    id: row.id,
    userId: row.userId,
    status: row.status,
    sourceFormat: row.sourceFormat,
    fileName: row.fileName,
    fileChecksum: row.fileChecksum,
    totalRecords: row.totalRecords,
    processedRecords: row.processedRecords,
    unresolvedRecords: row.unresolvedRecords,
    startedAt: row.startedAt?.toISOString() ?? null,
    completedAt: row.completedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Single Prisma-backed repository for the whole `import` module — mirrors
 * `PrismaTrackingRepository`/`PrismaFavoritesRepository`: one infrastructure
 * class implementing both `ImportJobRepositoryPort` and
 * `ImportRecordRepositoryPort`. Every lookup is explicitly scoped by
 * `userId` (OWASP A01 isolation). `create` intentionally lets a
 * `@@unique([userId, fileChecksum])` violation (Prisma P2002) propagate
 * unchanged — unlike favorites/lists' "catch P2002" idempotence fallback,
 * here the idempotence check already happened one layer up
 * (`CreateImportJobUseCase.execute` calls `findByChecksum` first), so a
 * P2002 reaching this far means a genuine race, and the caller is expected
 * to surface it rather than silently paper over it.
 */
@Injectable()
export class PrismaImportRepository implements ImportJobRepositoryPort, ImportRecordRepositoryPort {
  constructor(private readonly prisma: PrismaService) {}

  async findByChecksum(userId: string, checksum: string): Promise<ImportJobRecord | null> {
    const row = await this.prisma.importJob.findUnique({
      where: { userId_fileChecksum: { userId, fileChecksum: checksum } },
    });
    return row !== null ? toImportJobRecord(row) : null;
  }

  async create(input: CreateImportJobInput): Promise<ImportJobRecord> {
    const row = await this.prisma.importJob.create({
      data: {
        userId: input.userId,
        status: input.status,
        sourceFormat: input.sourceFormat,
        fileName: input.fileName,
        fileChecksum: input.fileChecksum,
        totalRecords: input.totalRecords,
      },
    });
    return toImportJobRecord(row);
  }

  async createWithRecords(
    input: CreateImportJobInput,
    records: Array<{ rowNumber: number; rawPayload: unknown }>,
  ): Promise<ImportJobRecord> {
    return this.prisma.$transaction(async (tx) => {
      const job = await tx.importJob.create({
        data: {
          userId: input.userId,
          status: input.status,
          sourceFormat: input.sourceFormat,
          fileName: input.fileName,
          fileChecksum: input.fileChecksum,
          totalRecords: input.totalRecords,
        },
      });
      if (records.length > 0) {
        await tx.importRecord.createMany({
          data: records.map((record) => ({
            importJobId: job.id,
            rowNumber: record.rowNumber,
            rawPayload: record.rawPayload as Prisma.InputJsonValue,
            status: 'PENDING' as const,
          })),
        });
      }
      return toImportJobRecord(job);
    });
  }

  async findById(jobId: string, userId: string): Promise<ImportJobRecord | null> {
    const row = await this.prisma.importJob.findUnique({ where: { id: jobId, userId } });
    return row !== null ? toImportJobRecord(row) : null;
  }

  async findAllByUser(userId: string): Promise<ImportJobRecord[]> {
    const rows = await this.prisma.importJob.findMany({ where: { userId } });
    return rows.map((row) => toImportJobRecord(row));
  }

  async createManyRaw(
    jobId: string,
    records: Array<{ rowNumber: number; rawPayload: unknown }>,
  ): Promise<void> {
    if (records.length === 0) {
      return;
    }
    await this.prisma.importRecord.createMany({
      data: records.map((record) => ({
        importJobId: jobId,
        rowNumber: record.rowNumber,
        rawPayload: record.rawPayload as Prisma.InputJsonValue,
      })),
    });
  }

  async findByJobAndStatus(
    jobId: string,
    status: ImportRecordStatus,
    options?: { afterId?: string; take: number },
  ): Promise<ImportRecordRow[]> {
    const rows = await this.prisma.importRecord.findMany({
      where: {
        importJobId: jobId,
        status,
        ...(options?.afterId !== undefined ? { id: { gt: options.afterId } } : {}),
      },
      orderBy: { id: 'asc' },
      ...(options !== undefined ? { take: options.take } : {}),
    });
    return rows.map((row) => ({
      id: row.id,
      rowNumber: row.rowNumber,
      rawPayload: row.rawPayload,
      createdAt: row.createdAt.toISOString(),
      resolutionNote: row.resolutionNote,
    }));
  }

  async updateStatus(recordId: string, status: ImportRecordStatus, resolutionNote: string | null): Promise<void> {
    await this.prisma.importRecord.update({
      where: { id: recordId },
      data: { status, resolutionNote },
    });
  }

  async resolveUnresolvedRecord(jobId: string, recordId: string, resolutionNote: string | null): Promise<number> {
    const { count } = await this.prisma.importRecord.updateMany({
      where: { id: recordId, importJobId: jobId, status: 'UNRESOLVED' },
      data: { status: 'RESOLVED', resolutionNote },
    });
    return count;
  }

  async resetUnresolvedToPending(jobId: string): Promise<number> {
    const { count } = await this.prisma.importRecord.updateMany({
      where: { importJobId: jobId, status: 'UNRESOLVED' },
      data: { status: 'PENDING', resolutionNote: null },
    });
    return count;
  }

  async markPending(jobId: string): Promise<void> {
    await this.prisma.importJob.update({
      where: { id: jobId },
      data: { status: 'PENDING', completedAt: null },
    });
  }

  async markProcessing(jobId: string, startedAt: string): Promise<boolean> {
    const { count } = await this.prisma.importJob.updateMany({
      where: { id: jobId, status: 'PENDING' },
      data: { status: 'PROCESSING', startedAt: new Date(startedAt) },
    });
    return count === 1;
  }

  async refreshCounters(jobId: string): Promise<{ processedRecords: number; unresolvedRecords: number }> {
    const [processedRecords, unresolvedRecords] = await Promise.all([
      this.prisma.importRecord.count({ where: { importJobId: jobId, status: 'RESOLVED' } }),
      this.prisma.importRecord.count({ where: { importJobId: jobId, status: 'UNRESOLVED' } }),
    ]);
    await this.prisma.importJob.update({
      where: { id: jobId },
      data: { processedRecords, unresolvedRecords },
    });
    return { processedRecords, unresolvedRecords };
  }

  async findAllRunnable(): Promise<Array<{ id: string; userId: string }>> {
    return this.prisma.importJob.findMany({
      where: { status: { in: ['PENDING', 'PROCESSING'] } },
      select: { id: true, userId: true },
    });
  }

  async finalize(jobId: string, input: FinalizeImportJobInput): Promise<void> {
    await this.prisma.importJob.update({
      where: { id: jobId },
      data: {
        status: input.status,
        processedRecords: input.processedRecords,
        unresolvedRecords: input.unresolvedRecords,
        completedAt: new Date(input.completedAt),
      },
    });
  }
}
