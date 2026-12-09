import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  PreconditionFailedException,
} from '@nestjs/common';
import { BrandsService, type Transaction } from '../brands/brands.service.js';
import { isUuid } from '../brands/brand-input.js';
import { DesignsRepository } from './designs.repository.js';
import type { DesignInput } from './design-input.js';
type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

/** List referenced asset IDs once, in a stable order for subsequent locks. */
function referencedAssetIds(input: DesignInput): string[] {
  return [
    ...new Set(
      input.layers
        .map((layer) => layer.assetId)
        .filter((id): id is string => typeof id === 'string'),
    ),
  ].sort();
}

/** Manage versioned, layered designs for posts the user may access. */
@Injectable()
export class DesignsService {
  constructor(
    private readonly repository: DesignsRepository,
    private readonly brands: BrandsService,
  ) {}
  /** Lock the post after checking brand access and hide unauthorized IDs. */
  private async withPost<T>(
    subject: string,
    postId: string,
    operation: (tx: Transaction, brandId: string) => Promise<T>,
  ): Promise<T> {
    if (!isUuid(postId)) throw new BadRequestException('Invalid post ID');
    const post = await this.repository.findPostBrandId(postId);
    if (!post) throw new NotFoundException('Post not found');
    try {
      return await this.brands.withAccess(subject, post.brandId, async (tx) => {
        const current = await this.repository.lockPost(
          tx,
          postId,
          post.brandId,
        );
        if (!current) throw new NotFoundException('Post not found');
        return operation(tx, post.brandId);
      });
    } catch (error) {
      if (error instanceof NotFoundException)
        throw new NotFoundException('Post not found');
      throw error;
    }
  }
  /** Map a stored design version to the API response. */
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

  /** Verify every referenced asset belongs to this brand and is ready. */
  private async validateAssets(
    tx: Transaction,
    brandId: string,
    assetIds: string[],
  ): Promise<void> {
    for (const id of assetIds) {
      const asset = await this.repository.findReadyAsset(tx, id, brandId);
      if (!asset) throw new BadRequestException('Design asset unavailable');
    }
  }

  /** Preserve references from this post to every asset used by the version. */
  private async ensureAssetReferences(
    tx: Transaction,
    postId: string,
    assetIds: string[],
  ): Promise<void> {
    for (const assetId of assetIds) {
      const existing = await this.repository.findReference(tx, postId, assetId);
      if (!existing) await this.repository.addReference(tx, postId, assetId);
    }
  }

  /** Return the current design version for an authorized post. */
  get(subject: string, postId: string) {
    return this.withPost(subject, postId, async (tx) => {
      const doc = await this.repository.findDocument(tx, postId);
      if (!doc) throw new NotFoundException('Design not found');
      const version = await this.repository.findVersion(
        tx,
        doc.id,
        doc.currentVersion,
      );
      if (!version) throw new Error('Design version missing');
      return this.map(doc, version);
    });
  }
  /** Save a new version only if the supplied version is still current. */
  save(
    subject: string,
    postId: string,
    expectedVersion: number,
    input: DesignInput,
  ) {
    return this.withPost(subject, postId, async (tx, brandId) => {
      const post = await this.repository.findPost(tx, postId, brandId);
      if (!post) throw new NotFoundException('Post not found');
      if (!['DRAFT', 'PLANNED', 'IN_REVIEW'].includes(post.status))
        throw new ConflictException(
          'Post design cannot be modified in its current status',
        );
      let doc = await this.repository.lockDocument(tx, postId);
      if ((doc?.currentVersion ?? 0) !== expectedVersion)
        throw new PreconditionFailedException('Design was modified');
      const assetIds = referencedAssetIds(input);
      await this.validateAssets(tx, brandId, assetIds);
      if (!doc) doc = await this.repository.createDocument(tx, postId);
      await this.ensureAssetReferences(tx, postId, assetIds);
      const nextVersion = expectedVersion + 1;
      const background = JSON.parse(
        JSON.stringify(input.background),
      ) as JsonValue;
      const layers = JSON.parse(JSON.stringify(input.layers)) as JsonValue;
      const version = await this.repository.createVersion(
        tx,
        doc.id,
        nextVersion,
        input,
        background,
        layers,
      );
      const updated = await this.repository.updateVersion(
        tx,
        doc.id,
        nextVersion,
      );
      if (!updated) throw new Error('Design update failed');
      return this.map(updated, version);
    });
  }
}
