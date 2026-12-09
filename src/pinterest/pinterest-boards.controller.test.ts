import { describe, expect, it, vi } from 'vitest';
import { PinterestBoardsController } from './pinterest-boards.controller.js';

describe('Pinterest board selection', () => {
  it('returns only selected account boards without returning the access token', async () => {
    const listBoards = vi.fn().mockResolvedValue({
      items: [{ id: '123', name: 'Board', privacy: 'SECRET' }],
      bookmark: 'next',
    });
    const accounts = {
      // Match the asynchronous dependency contract. skipcq: JS-0116
      withConnectedAccount: vi.fn(async (_subject, _id, _platform, callback) =>
        callback({ accessToken: 'secret' }),
      ),
    };
    const controller = new PinterestBoardsController(
      accounts as never,
      { get: () => ({ listBoards }) } as never,
    );
    const result = await controller.list(
      { auth: { subject: 'user' } } as never,
      'account',
      undefined,
      '20',
    );
    expect(result).toEqual({
      data: [{ id: '123', name: 'Board' }],
      page: { hasMore: true, nextCursor: 'next' },
    });
    expect(JSON.stringify(result)).not.toContain('secret');
    expect(listBoards).toHaveBeenCalledWith('secret', {
      pageSize: 20,
      bookmark: undefined,
    });
  });
});
