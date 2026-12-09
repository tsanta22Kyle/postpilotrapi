import { describe, expect, it, vi } from 'vitest';
import { DesignsService } from './designs.service.js';

describe('design access', () => {
  it('returns not found for an unknown post', async () => {
    const repository = { findPostBrandId: vi.fn().mockResolvedValue(null) };
    const service = new DesignsService(repository as never, {} as never);
    await expect(
      service.get('user', 'bfb1cd4e-cd44-4556-839c-d2eeffb5ea96'),
    ).rejects.toThrow('Post not found');
  });
});
