import { describe, expect, it, vi } from 'vitest';
import { PlanningService } from './planning.service.js';

describe('campaign planning access', () => {
  it('returns not found for an unknown campaign', async () => {
    const repository = { findCampaignBrandId: vi.fn().mockResolvedValue(null) };
    const service = new PlanningService(repository as never, {} as never);
    await expect(
      service.get('user', 'bfb1cd4e-cd44-4556-839c-d2eeffb5ea96'),
    ).rejects.toThrow('Campaign not found');
  });
});
