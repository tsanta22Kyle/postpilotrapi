import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../core/database.service.js';
import type { Transaction } from '../brands/brands.repository.js';

/** Persist publication operations inside authorized caller transactions. */
@Injectable()
export class PublicationsRepository {
  constructor(private readonly database: DatabaseService) {}
  /** Find the post associated with a publication. */
  findPostId(id: string) {
    return this.database.db.orm.public.Publication.where({ id })
      .select('postId')
      .first();
  }
  /** Resolve the brand associated with a post. */
  findPostBrandId(id: string) {
    return this.database.db.orm.public.Post.where({ id })
      .select('brandId')
      .first();
  }
  /** List post identifiers belonging to a brand. */
  listPostIds(tx: Transaction, brandId: string) {
    return tx.orm.public.Post.where({ brandId }).select('id').all();
  }
  /** List matching publications with cursor pagination. */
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
  /** Resolve social platform names for publication accounts. */
  listPlatforms(tx: Transaction, ids: string[]) {
    return tx.orm.public.SocialAccount.where((row) => row.id.in(ids))
      .select('id', 'platform')
      .all();
  }
  /** Read a publication record. */
  find(tx: Transaction, id: string) {
    return tx.orm.public.Publication.where({ id }).first();
  }
  /** Lock a publication before changing it. */
  lock(tx: Transaction, id: string) {
    return tx.orm.public.Publication.where({ id }).forNoKeyUpdate().first();
  }
  /** Read a post scoped to a brand. */
  findPost(tx: Transaction, id: string, brandId: string) {
    return tx.orm.public.Post.where({ id, brandId }).first();
  }
  /** Read a social account scoped to a brand. */
  findAccount(tx: Transaction, id: string, brandId: string) {
    return tx.orm.public.SocialAccount.where({ id, brandId }).first();
  }
  /** Share-lock a non-deleted post for retry checks. */
  lockRetryPost(tx: Transaction, id: string, brandId: string) {
    return tx.orm.public.Post.where({ id, brandId, deletedAt: null })
      .forShare()
      .first();
  }
  /** Share-lock a brand social account for retry checks. */
  lockRetryAccount(tx: Transaction, id: string, brandId: string) {
    return tx.orm.public.SocialAccount.where({ id, brandId })
      .forShare()
      .first();
  }
  /** Lock a durable publication job before cancellation. */
  lockJob(tx: Transaction, id: string) {
    return tx.orm.public.DurableJob.where({ id }).forNoKeyUpdate().first();
  }
  /** Mark a durable job cancelled. */
  cancelJob(tx: Transaction, id: string) {
    return tx.orm.public.DurableJob.where({ id }).update({
      status: 'CANCELLED',
      updatedAt: new Date(),
    });
  }
  /** Mark a publication cancelled. */
  cancel(tx: Transaction, id: string) {
    return tx.orm.public.Publication.where({ id }).update({
      status: 'CANCELLED',
      updatedAt: new Date(),
    });
  }
}
