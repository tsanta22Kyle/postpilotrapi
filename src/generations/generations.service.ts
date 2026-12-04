import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isUuid } from '../brands/brand-input.js';
import { BrandsService, type Transaction } from '../brands/brands.service.js';
import { DatabaseService } from '../core/database.service.js';
type GenerationRow = {
  id: string;
  brandId: string;
  postId: string | null;
  jobId: string;
  status: string;
  progress: number;
  currentStage: string | null;
  stages: unknown;
  resultPost: unknown;
  error: unknown;
  createdAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
};
@Injectable()
export class GenerationsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly brands: BrandsService,
  ) {}
  private map(generation: GenerationRow) {
    return {
      id: generation.id,
      postId: generation.postId,
      status: generation.status,
      progress: generation.progress,
      currentStage: generation.currentStage,
      stages: generation.stages,
      resultPost: generation.resultPost,
      error: generation.error,
      createdAt: generation.createdAt,
      startedAt: generation.startedAt,
      completedAt: generation.completedAt,
    };
  }
  private async withGeneration<T>(
    subject: string,
    id: string,
    action: (tx: Transaction, row: GenerationRow) => Promise<T>,
  ): Promise<T> {
    if (!isUuid(id)) throw new BadRequestException('Invalid generation ID');
    const initial = await this.database.db.orm.public.Generation.where({ id })
      .select('brandId')
      .first();
    if (!initial) throw new NotFoundException('Generation not found');
    try {
      return await this.brands.withAccess(
        subject,
        initial.brandId,
        async (tx) => {
          const row = await tx.orm.public.Generation.where({
            id,
            brandId: initial.brandId,
          }).first();
          if (!row) throw new NotFoundException('Generation not found');
          return action(tx, row);
        },
      );
    } catch (error) {
      if (error instanceof NotFoundException)
        throw new NotFoundException('Generation not found');
      throw error;
    }
  }
  async get(subject: string, id: string) {
    return this.withGeneration(subject, id, async (tx, row) => {
      if (row.status !== 'CANCELLATION_REQUESTED') return this.map(row);
      const job = await tx.orm.public.DurableJob.where({
        id: row.jobId,
        queue: 'ai',
        operation: 'generate',
        recordId: id,
      })
        .forNoKeyUpdate()
        .first();
      const current = await tx.orm.public.Generation.where({ id })
        .forNoKeyUpdate()
        .first();
      if (!current) throw new NotFoundException('Generation not found');
      if (
        current.status === 'CANCELLATION_REQUESTED' &&
        job?.status === 'CANCELLED'
      ) {
        const updated = await tx.orm.public.Generation.where({ id }).update({
          status: 'CANCELLED',
          completedAt: new Date(),
        });
        if (updated) return this.map(updated);
      }
      return this.map(current);
    });
  }
  async cancel(subject: string, id: string) {
    return this.withGeneration(subject, id, async (tx, row) => {
      const job = await tx.orm.public.DurableJob.where({
        id: row.jobId,
        queue: 'ai',
        operation: 'generate',
        recordId: id,
      })
        .forNoKeyUpdate()
        .first();
      const current = await tx.orm.public.Generation.where({ id })
        .forNoKeyUpdate()
        .first();
      if (!current) throw new NotFoundException('Generation not found');
      if (['COMPLETED', 'FAILED', 'CANCELLED'].includes(current.status))
        return this.map(current);
      if (!job) throw new ConflictException('Generation job is unavailable');
      if (['SUCCEEDED', 'FAILED'].includes(job.status))
        throw new ConflictException('Generation is already finishing');
      const status =
        job.status === 'PENDING' || job.status === 'CANCELLED'
          ? 'CANCELLED'
          : 'CANCELLATION_REQUESTED';
      if (
        !['PENDING', 'RUNNING', 'CANCEL_REQUESTED', 'CANCELLED'].includes(
          job.status,
        )
      )
        throw new ConflictException('Generation job is unavailable');
      if (job.status === 'PENDING' || job.status === 'RUNNING')
        await tx.orm.public.DurableJob.where({ id: job.id }).update({
          status: status === 'CANCELLED' ? 'CANCELLED' : 'CANCEL_REQUESTED',
          updatedAt: new Date(),
        });
      const updated = await tx.orm.public.Generation.where({ id }).update({
        status,
        ...(status === 'CANCELLED' ? { completedAt: new Date() } : {}),
      });
      if (!updated) throw new Error('Generation update failed');
      return this.map(updated);
    });
  }
}
