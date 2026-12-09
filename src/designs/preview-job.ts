import { isUuid } from '../brands/brand-input.js';
import type {
  QueueHandler,
  QueueHandlerContext,
} from '../queues/queue-execution.types.js';
import type { DesignInput } from './design-input.js';
import { renderPreview, type RenderedPreview } from './preview-renderer.js';

export interface PreviewWork {
  jobId: string;
  generationId: string;
  brandId: string;
  postId: string;
  designVersionId: string;
  quality: 'LOW' | 'STANDARD';
  design: DesignInput;
}

/**
 * No production gateway is registered yet. An implementation must load an
 * immutable authorized design version for the claimed generation, bound
 * reads to READY assets belonging to its brand and enforce byte limits while
 * streaming. commit must be idempotent and fenced by the durable queue lease,
 * persist the rendered Asset plus version-specific link and Generation result
 * atomically, and clean or reconcile orphaned uploads. Never expose credentials
 * or permanent storage keys, and do not mark work successful before commit.
 */
export interface PreviewGateway {
  load(context: QueueHandlerContext): Promise<PreviewWork>;
  readAsset(
    work: PreviewWork,
    assetId: string,
    context: QueueHandlerContext,
  ): Promise<Buffer>;
  commit(
    work: PreviewWork,
    preview: RenderedPreview,
    context: QueueHandlerContext,
  ): Promise<void>;
}

export function createPreviewHandler(gateway: PreviewGateway): QueueHandler {
  return {
    queue: 'design',
    operation: 'render-preview',
    async run(context) {
      await context.checkpoint();
      const work = await gateway.load(context);
      if (
        !work ||
        work.jobId !== context.jobId ||
        work.generationId !== context.recordId ||
        ![
          work.jobId,
          work.generationId,
          work.brandId,
          work.postId,
          work.designVersionId,
        ].every((id) => typeof id === 'string' && isUuid(id))
      )
        throw new Error('Invalid preview work');
      const preview = await renderPreview(work.design, {
        quality: work.quality,
        signal: context.signal,
        readAsset: (id) => gateway.readAsset(work, id, context),
      });
      await context.checkpoint();
      await gateway.commit(work, preview, context);
    },
  };
}
