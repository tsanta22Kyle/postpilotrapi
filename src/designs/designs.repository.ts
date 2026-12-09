import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../core/database.service.js';
import type { Transaction } from '../brands/brands.repository.js';
import type { DesignInput } from './design-input.js';
type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
@Injectable()
export class DesignsRepository {
  constructor(private readonly database: DatabaseService) {}
  findPostBrandId(id: string) {
    return this.database.db.orm.public.Post.where({ id, deletedAt: null })
      .select('brandId')
      .first();
  }
  lockPost(tx: Transaction, id: string, brandId: string) {
    return tx.orm.public.Post.where({ id, brandId, deletedAt: null })
      .forNoKeyUpdate()
      .first();
  }
  findPost(tx: Transaction, id: string, brandId: string) {
    return tx.orm.public.Post.where({ id, brandId, deletedAt: null }).first();
  }
  findDocument(tx: Transaction, postId: string) {
    return tx.orm.public.DesignDocument.where({ postId }).first();
  }
  lockDocument(tx: Transaction, postId: string) {
    return tx.orm.public.DesignDocument.where({ postId })
      .forNoKeyUpdate()
      .first();
  }
  findVersion(tx: Transaction, documentId: string, version: number) {
    return tx.orm.public.DesignVersion.where({ documentId, version }).first();
  }
  findReadyAsset(tx: Transaction, id: string, brandId: string) {
    return tx.orm.public.Asset.where({
      id,
      brandId,
      status: 'READY',
      deletedAt: null,
    })
      .forShare()
      .first();
  }
  createDocument(tx: Transaction, postId: string) {
    return tx.orm.public.DesignDocument.create({ postId, currentVersion: 0 });
  }
  findReference(tx: Transaction, postId: string, assetId: string) {
    return tx.orm.public.PostAsset.where({
      postId,
      assetId,
      role: 'REFERENCE',
    }).first();
  }
  addReference(tx: Transaction, postId: string, assetId: string) {
    return tx.orm.public.PostAsset.create({
      postId,
      assetId,
      role: 'REFERENCE',
    });
  }
  createVersion(
    tx: Transaction,
    documentId: string,
    version: number,
    input: DesignInput,
    background: JsonValue,
    layers: JsonValue,
  ) {
    return tx.orm.public.DesignVersion.create({
      documentId,
      version,
      width: input.width,
      height: input.height,
      background,
      layers,
    });
  }
  updateVersion(tx: Transaction, id: string, currentVersion: number) {
    return tx.orm.public.DesignDocument.where({ id }).update({
      currentVersion,
      updatedAt: new Date(),
    });
  }
}
