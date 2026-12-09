import { describe, expect, it, vi } from 'vitest';
import { createPreviewHandler, type PreviewGateway } from './preview-job.js';

const id = 'd3c46860-d740-48a8-bdaf-738fb712d496';
const recordId = 'd3c46860-d740-48a8-bdaf-738fb712d497';
function setup() {
  const context = {
    jobId: id,
    recordId,
    fence: 1n,
    attemptNumber: 1,
    maxAttempts: 5,
    signal: new AbortController().signal,
    checkpoint: vi.fn().mockResolvedValue(undefined), // skipcq: JS-W1042
  };
  const work = {
    jobId: id,
    generationId: recordId,
    brandId: 'd3c46860-d740-48a8-bdaf-738fb712d498',
    postId: 'd3c46860-d740-48a8-bdaf-738fb712d499',
    designVersionId: 'd3c46860-d740-48a8-bdaf-738fb712d490',
    quality: 'LOW' as const,
    design: { width: 20, height: 10, background: {}, layers: [] },
  };
  const gateway = {
    load: vi.fn().mockResolvedValue(work),
    readAsset: vi.fn(),
    commit: vi.fn().mockResolvedValue(undefined), // skipcq: JS-W1042
  };
  return {
    context,
    work,
    gateway,
    handler: createPreviewHandler(gateway as unknown as PreviewGateway),
  };
}
describe('design preview job integration contract', () => {
  it('renders the immutable work and commits only after checkpoints', async () => {
    const { context, gateway, handler } = setup();
    expect(handler).toMatchObject({
      queue: 'design',
      operation: 'render-preview',
    });
    await handler.run(context);
    expect(context.checkpoint).toHaveBeenCalledTimes(2);
    expect(gateway.commit).toHaveBeenCalledWith(
      expect.objectContaining({ generationId: recordId }),
      expect.objectContaining({
        mimeType: 'image/webp',
        width: 20,
        height: 10,
      }),
      context,
    );
  });
  it('does not commit mismatched generation work or unsupported designs', async () => {
    const { context, work, gateway, handler } = setup();
    gateway.load.mockResolvedValueOnce({ ...work, generationId: id });
    await expect(handler.run(context)).rejects.toThrow('Invalid preview work');
    gateway.load.mockResolvedValueOnce({
      ...work,
      design: { ...work.design, background: { gradient: 'unsupported' } },
    });
    await expect(handler.run(context)).rejects.toThrow('Unsupported');
    expect(gateway.commit).not.toHaveBeenCalled();
  });
});
