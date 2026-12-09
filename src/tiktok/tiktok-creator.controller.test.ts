import { describe, expect, it, vi } from 'vitest';
import { TikTokCreatorController } from './tiktok-creator.controller.js';

describe('TikTok creator information', () => {
  it('returns only creator choices and never the access token', async () => {
    const creatorInfo = vi.fn().mockResolvedValue({
      username: 'creator',
      nickname: 'Creator',
      privacyOptions: ['SELF_ONLY'],
      commentDisabled: false,
    });
    const accounts = {
      // Match the asynchronous dependency contract. skipcq: JS-0116
      withConnectedAccount: vi.fn(async (_subject, _id, _platform, callback) =>
        callback({ accessToken: 'secret' }),
      ),
    };
    const controller = new TikTokCreatorController(
      accounts as never,
      { get: () => ({ creatorInfo }) } as never,
    );
    const result = await controller.get(
      { auth: { subject: 'user' } } as never,
      'account',
    );
    expect(result).toEqual({
      creatorUsername: 'creator',
      creatorDisplayName: 'Creator',
      privacyLevels: ['SELF_ONLY'],
      commentsAllowed: true,
    });
    expect(JSON.stringify(result)).not.toContain('secret');
  });
});
