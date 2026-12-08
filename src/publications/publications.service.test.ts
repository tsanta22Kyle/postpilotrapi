import { describe, expect, it, vi } from 'vitest';
import { PublicationsService } from './publications.service.js';

describe('publication access', () => {
  it('returns not found when no publication exists', async () => {
    const repository = { findPostId: vi.fn().mockResolvedValue(null) };
    const service = new PublicationsService(repository as never, {} as never);
    await expect(
      service.get('user', 'bfb1cd4e-cd44-4556-839c-d2eeffb5ea96'),
    ).rejects.toThrow('Publication not found');
  });
});
