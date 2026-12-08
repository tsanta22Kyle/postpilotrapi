import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../core/database.service.js';
import type { Transaction } from '../brands/brands.repository.js';

@Injectable()
export class GenerationsRepository {
  constructor(private readonly database: DatabaseService) {}
  findBrandId(id: string) {
    return this.database.db.orm.public.Generation.where({ id })
      .select('brandId')
      .first();
  }
  find(tx: Transaction, id: string, brandId: string) {
    return tx.orm.public.Generation.where({ id, brandId }).first();
  }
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
  lockGeneration(tx: Transaction, id: string) {
    return tx.orm.public.Generation.where({ id }).forNoKeyUpdate().first();
  }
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
