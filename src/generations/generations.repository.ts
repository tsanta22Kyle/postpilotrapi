import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../core/database.service.js';
import type { Transaction } from '../brands/brands.repository.js';

/** Persist and lock generations and their durable cancellation jobs. */
@Injectable()
export class GenerationsRepository {
  constructor(private readonly database: DatabaseService) {}
  /** Find the owning brand before entering an authorized transaction. */
  findBrandId(id: string) {
    return this.database.db.orm.public.Generation.where({ id })
      .select('brandId')
      .first();
  }
  /** Find a generation only within its authorized brand. */
  find(tx: Transaction, id: string, brandId: string) {
    return tx.orm.public.Generation.where({ id, brandId }).first();
  }
  /** Lock the durable generation job before a cancellation decision. */
  lockJob(tx: Transaction, jobId: string, generationId: string) {
    return tx.orm.public.DurableJob.where({
      id: jobId,
      queue: 'ai',
      operation: 'generate',
      recordId: generationId,
    })
      .forNoKeyUpdate()
      .first();
  }
  /** Lock the generation record while reconciling its state. */
  lockGeneration(tx: Transaction, id: string) {
    return tx.orm.public.Generation.where({ id }).forNoKeyUpdate().first();
  }
  /** Persist the requested cancellation state on the durable job. */
  cancelJob(
    tx: Transaction,
    id: string,
    status: 'CANCELLED' | 'CANCEL_REQUESTED',
  ) {
    return tx.orm.public.DurableJob.where({ id }).update({
      status,
      updatedAt: new Date(),
    });
  }
  /** Persist cancellation and timestamp a completed cancellation. */
  cancelGeneration(
    tx: Transaction,
    id: string,
    status: 'CANCELLED' | 'CANCELLATION_REQUESTED',
  ) {
    return tx.orm.public.Generation.where({ id }).update({
      status,
      ...(status === 'CANCELLED' ? { completedAt: new Date() } : {}),
    });
  }
}
