import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isUuid } from '../brands/brand-input.js';
import { BrandsService, type Transaction } from '../brands/brands.service.js';
import { GenerationsRepository } from './generations.repository.js';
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

/** Choose the generation status without cancelling a job that is finishing. */
function cancellationStatus(
  jobStatus: string,
): 'CANCELLED' | 'CANCELLATION_REQUESTED' {
  if (['SUCCEEDED', 'FAILED'].includes(jobStatus))
    throw new ConflictException('Generation is already finishing');
  if (
    !['PENDING', 'RUNNING', 'CANCEL_REQUESTED', 'CANCELLED'].includes(jobStatus)
  )
    throw new ConflictException('Generation job is unavailable');
  return jobStatus === 'PENDING' || jobStatus === 'CANCELLED'
    ? 'CANCELLED'
    : 'CANCELLATION_REQUESTED';
}

/** Authorize generation reads and reconcile cancellation state. */
@Injectable()
export class GenerationsService {
  constructor(
    private readonly repository: GenerationsRepository,
    private readonly brands: BrandsService,
  ) {}
  /** Expose generation status without leaking persistence-only fields. */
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
  /** Authorize the brand and recheck the generation inside its transaction. */
  private async withGeneration<T>(
    subject: string,
    id: string,
    action: (tx: Transaction, row: GenerationRow) => Promise<T>,
  ): Promise<T> {
    if (!isUuid(id)) throw new BadRequestException('Invalid generation ID');
    const initial = await this.repository.findBrandId(id);
    if (!initial) throw new NotFoundException('Generation not found');
    try {
      return await this.brands.withAccess(
        subject,
        initial.brandId,
        async (tx) => {
          const row = await this.repository.find(tx, id, initial.brandId);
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
  /** Reconcile generation cancellation with the durable job state. */
  private async reconcileCancellation(
    tx: Transaction,
    id: string,
    row: GenerationRow,
  ): Promise<GenerationRow> {
    if (row.status !== 'CANCELLATION_REQUESTED') return row;
    const job = await this.repository.lockJob(tx, row.jobId, id);
    const current = await this.repository.lockGeneration(tx, id);
    if (!current) throw new NotFoundException('Generation not found');
    if (
      current.status !== 'CANCELLATION_REQUESTED' ||
      job?.status !== 'CANCELLED'
    )
      return current;
    return (
      (await this.repository.cancelGeneration(tx, id, 'CANCELLED')) ?? current
    );
  }

  /** Return an authorized generation after reconciling pending cancellation. */
  get(subject: string, id: string) {
    return this.withGeneration(subject, id, async (tx, row) =>
      this.map(await this.reconcileCancellation(tx, id, row)),
    );
  }
  /** Request or complete cancellation according to the durable job state. */
  cancel(subject: string, id: string) {
    return this.withGeneration(subject, id, async (tx, row) => {
      const job = await this.repository.lockJob(tx, row.jobId, id);
      const current = await this.repository.lockGeneration(tx, id);
      if (!current) throw new NotFoundException('Generation not found');
      if (['COMPLETED', 'FAILED', 'CANCELLED'].includes(current.status))
        return this.map(current);
      if (!job) throw new ConflictException('Generation job is unavailable');
      const status = cancellationStatus(job.status);
      if (job.status === 'PENDING' || job.status === 'RUNNING')
        await this.repository.cancelJob(
          tx,
          job.id,
          status === 'CANCELLED' ? 'CANCELLED' : 'CANCEL_REQUESTED',
        );
      const updated = await this.repository.cancelGeneration(tx, id, status);
      if (!updated) throw new Error('Generation update failed');
      return this.map(updated);
    });
  }
}
