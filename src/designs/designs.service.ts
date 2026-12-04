import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  PreconditionFailedException,
} from '@nestjs/common';
import { BrandsService, type Transaction } from '../brands/brands.service.js';
import { isUuid } from '../brands/brand-input.js';
import { DatabaseService } from '../core/database.service.js';
import type { DesignInput } from './design-input.js';
type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

@Injectable()
export class DesignsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly brands: BrandsService,
  ) {}
  private async withPost<T>(
    subject: string,
    postId: string,
    operation: (tx: Transaction, brandId: string) => Promise<T>,
  ): Promise<T> {
    if (!isUuid(postId)) throw new BadRequestException('Invalid post ID');
    const post = await this.database.db.orm.public.Post.where({
      id: postId,
      deletedAt: null,
    })
      .select('brandId')
      .first();
    if (!post) throw new NotFoundException('Post not found');
    try {
      return await this.brands.withAccess(subject, post.brandId, async (tx) => {
        const current = await tx.orm.public.Post.where({
          id: postId,
          brandId: post.brandId,
          deletedAt: null,
        })
          .forNoKeyUpdate()
          .first();
        if (!current) throw new NotFoundException('Post not found');
        return operation(tx, post.brandId);
      });
    } catch (error) {
      if (error instanceof NotFoundException)
        throw new NotFoundException('Post not found');
      throw error;
    }
  }
  private map(
    doc: { id: string; postId: string; updatedAt: Date },
    version: {
      version: number;
      width: number;
      height: number;
      background: unknown;
      layers: unknown;
    },
  ) {
    return {
      id: doc.id,
      postId: doc.postId,
      width: version.width,
      height: version.height,
      background: version.background,
      layers: version.layers,
      version: version.version,
      previewUrl: null,
      exportUrl: null,
      updatedAt: doc.updatedAt,
    };
  }
  async get(subject: string, postId: string) {
    return this.withPost(subject, postId, async (tx) => {
      const doc = await tx.orm.public.DesignDocument.where({ postId }).first();
      if (!doc) throw new NotFoundException('Design not found');
      const version = await tx.orm.public.DesignVersion.where({
        documentId: doc.id,
        version: doc.currentVersion,
      }).first();
      if (!version) throw new Error('Design version missing');
      return this.map(doc, version);
    });
  }
  async save(
    subject: string,
    postId: string,
    expectedVersion: number,
    input: DesignInput,
  ) {
    return this.withPost(subject, postId, async (tx, brandId) => {
      const post = await tx.orm.public.Post.where({
        id: postId,
        brandId,
        deletedAt: null,
      }).first();
      if (!post) throw new NotFoundException('Post not found');
      if (!['DRAFT', 'PLANNED', 'IN_REVIEW'].includes(post.status))
        throw new ConflictException(
          'Post design cannot be modified in its current status',
        );
      let doc = await tx.orm.public.DesignDocument.where({ postId })
        .forNoKeyUpdate()
        .first();
      if ((doc?.currentVersion ?? 0) !== expectedVersion)
        throw new PreconditionFailedException('Design was modified');
      const assetIds = [
        ...new Set(
          input.layers
            .map((layer) => layer.assetId)
            .filter((id): id is string => typeof id === 'string'),
        ),
      ].sort();
      for (const id of assetIds) {
        const asset = await tx.orm.public.Asset.where({
          id,
          brandId,
          status: 'READY',
          deletedAt: null,
        })
          .forShare()
          .first();
        if (!asset) throw new BadRequestException('Design asset unavailable');
      }
      if (!doc)
        doc = await tx.orm.public.DesignDocument.create({
          postId,
          currentVersion: 0,
        });
      for (const assetId of assetIds) {
        const existing = await tx.orm.public.PostAsset.where({
          postId,
          assetId,
          role: 'REFERENCE',
        }).first();
        if (!existing)
          await tx.orm.public.PostAsset.create({
            postId,
            assetId,
            role: 'REFERENCE',
          });
      }
      const nextVersion = expectedVersion + 1;
      const background = JSON.parse(
        JSON.stringify(input.background),
      ) as JsonValue;
      const layers = JSON.parse(JSON.stringify(input.layers)) as JsonValue;
      const version = await tx.orm.public.DesignVersion.create({
        documentId: doc.id,
        version: nextVersion,
        width: input.width,
        height: input.height,
        background,
        layers,
      });
      const updated = await tx.orm.public.DesignDocument.where({
        id: doc.id,
      }).update({ currentVersion: nextVersion, updatedAt: new Date() });
      if (!updated) throw new Error('Design update failed');
      return this.map(updated, version);
    });
  }
}
