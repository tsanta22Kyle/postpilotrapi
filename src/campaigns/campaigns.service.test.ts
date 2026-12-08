import { describe, expect, it, vi } from 'vitest';
import { CampaignsService } from './campaigns.service.js';

describe('campaign access', () => {
  it('returns not found when the campaign does not exist', async () => {
    const repository = { findBrandId: vi.fn().mockResolvedValue(null) };
    const service = new CampaignsService(repository as never, {} as never);
    await expect(
      service.get('user', 'bfb1cd4e-cd44-4556-839c-d2eeffb5ea96'),
    ).rejects.toThrow('Campaign not found');
  });
});
