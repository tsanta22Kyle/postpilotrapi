import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../core/database.service.js';
import type { Transaction } from '../brands/brands.repository.js';

@Injectable()
export class PublicationsRepository {
  constructor(private readonly database: DatabaseService) {}
  findPostId(id: string) {
    return this.database.db.orm.public.Publication.where({ id })
      .select('postId')
      .first();
  }
  findPostBrandId(id: string) {
    return this.database.db.orm.public.Post.where({ id })
      .select('brandId')
      .first();
  }
  listPostIds(tx: Transaction, brandId: string) {
    return tx.orm.public.Post.where({ brandId }).select('id').all();
  }
  list(
    tx: Transaction,
    postIds: string[],
    status: string | undefined,
    from: Date | undefined,
    to: Date | undefined,
    cursor: string | undefined,
    limit: number,
  ) {
    let query = tx.orm.public.Publication.where((row) =>
      row.postId.in(postIds),
    );
    if (status) query = query.where({ status });
    if (from) query = query.where((row) => row.scheduledAt.gte(from));
    if (to) query = query.where((row) => row.scheduledAt.lt(to));
    if (cursor) query = query.where((row) => row.id.gt(cursor));
    return query
      .orderBy((row) => row.id.asc())
      .limit(limit + 1)
      .all();
  }
  listPlatforms(tx: Transaction, ids: string[]) {
    return tx.orm.public.SocialAccount.where((row) => row.id.in(ids))
      .select('id', 'platform')
      .all();
  }
  find(tx: Transaction, id: string) {
    return tx.orm.public.Publication.where({ id }).first();
  }
  lock(tx: Transaction, id: string) {
    return tx.orm.public.Publication.where({ id }).forNoKeyUpdate().first();
  }
  findPost(tx: Transaction, id: string, brandId: string) {
    return tx.orm.public.Post.where({ id, brandId }).first();
  }
  findAccount(tx: Transaction, id: string, brandId: string) {
    return tx.orm.public.SocialAccount.where({ id, brandId }).first();
  }
  lockRetryPost(tx: Transaction, id: string, brandId: string) {
    return tx.orm.public.Post.where({ id, brandId, deletedAt: null })
      .forShare()
      .first();
  }
  lockRetryAccount(tx: Transaction, id: string, brandId: string) {
    return tx.orm.public.SocialAccount.where({ id, brandId })
      .forShare()
      .first();
  }
  lockJob(tx: Transaction, id: string) {
    return tx.orm.public.DurableJob.where({ id }).forNoKeyUpdate().first();
  }
  cancelJob(tx: Transaction, id: string) {
    return tx.orm.public.DurableJob.where({ id }).update({
      status: 'CANCELLED',
      updatedAt: new Date(),
    });
  }
  cancel(tx: Transaction, id: string) {
    return tx.orm.public.Publication.where({ id }).update({
      status: 'CANCELLED',
      updatedAt: new Date(),
    });
  }
}
