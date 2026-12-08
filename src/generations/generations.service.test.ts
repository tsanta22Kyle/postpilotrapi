import { describe, expect, it, vi } from 'vitest';
import { GenerationsService } from './generations.service.js';

describe('generation access', () => {
  it('returns not found when a generation has no matching record', async () => {
    const repository = { findBrandId: vi.fn().mockResolvedValue(null) };
    const service = new GenerationsService(repository as never, {} as never);
    await expect(
      service.get('user', 'bfb1cd4e-cd44-4556-839c-d2eeffb5ea96'),
    ).rejects.toThrow('Generation not found');
  });
});
