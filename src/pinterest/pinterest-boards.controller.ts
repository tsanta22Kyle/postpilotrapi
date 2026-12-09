import {
  BadRequestException,
  Controller,
  Get,
  Param,
  Query,
  Req,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Request } from 'express';
import { SocialAccountsService } from '../social-accounts/social-accounts.service.js';
import { SocialProviderRegistry } from '../social-accounts/social-provider.js';
import type { PinterestAdapter } from './pinterest-adapter.js';

type AuthenticatedRequest = Request & { auth: { subject: string } };

/** Validate board pagination without exposing provider-specific limits. */
function parseBoardPagination(
  cursor: unknown,
  limit: unknown,
): {
  pageSize: number;
  bookmark: string | undefined;
} {
  if (
    cursor !== undefined &&
    (typeof cursor !== 'string' || !cursor || cursor.length > 4096)
  )
    throw new BadRequestException('Invalid cursor');
  if (
    limit !== undefined &&
    (typeof limit !== 'string' ||
      !/^[0-9]+$/.test(limit) ||
      Number(limit) < 1 ||
      Number(limit) > 100)
  )
    throw new BadRequestException('Invalid limit');
  return {
    pageSize: limit === undefined ? 20 : Number(limit),
    bookmark: cursor as string | undefined,
  };
}

@Controller('social-accounts/:socialAccountId/pinterest-boards')
export class PinterestBoardsController {
  constructor(
    private readonly accounts: SocialAccountsService,
    private readonly providers: SocialProviderRegistry,
  ) {}
  @Get()
  // Keep validation errors as promise rejections. skipcq: JS-0116
  async list(
    @Req() req: AuthenticatedRequest,
    @Param('socialAccountId') accountId: string,
    @Query('cursor') cursor: unknown,
    @Query('limit') limit: unknown,
  ) {
    const pagination = parseBoardPagination(cursor, limit);
    const provider = this.providers.get('PINTEREST');
    if (
      !('listBoards' in provider) ||
      typeof provider.listBoards !== 'function'
    )
      throw new ServiceUnavailableException(
        'Pinterest board selection unavailable',
      );
    const adapter = provider as PinterestAdapter;
    return this.accounts.withConnectedAccount(
      req.auth.subject,
      accountId,
      'PINTEREST',
      async (account) => {
        const page = await adapter.listBoards(account.accessToken, pagination);
        return {
          data: page.items.map((item) => ({ id: item.id, name: item.name })),
          page: { hasMore: page.bookmark !== null, nextCursor: page.bookmark },
        };
      },
    );
  }
}
