import { describe, expect, it, vi } from 'vitest';
import { AssetsController } from './assets.controller.js';

describe('assets HTTP input', () => {
  it('rejects unsupported upload MIME types before reaching the service', () => {
    const service = { requestUpload: vi.fn() };
    const controller = new AssetsController(service as never);
    const req = { auth: { subject: 'user' } } as never;
    expect(() =>
      controller.requestUpload(req, 'brand', {
        filename: 'secret',
        mimeType: 'text/plain',
        type: 'OTHER',
        sizeBytes: 1,
      }),
    ).toThrow();
    expect(service.requestUpload).not.toHaveBeenCalled();
  });
});
