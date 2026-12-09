import {
  Body,
  Controller,
  Get,
  HttpCode,
  Patch,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { Public } from '../auth/auth.guard.js';
import { AccountService } from './account.service.js';
import { parseIdentityEvent, verifyWebhook } from './webhook.js';

type AuthenticatedRequest = Request & { auth: { subject: string } };

/** Expose the authenticated profile and signed identity webhook. */
@Controller()
export class AccountController {
  constructor(
    private readonly accounts: AccountService,
    private readonly config: ConfigService,
  ) {}
  /** Verify the signature against the raw body before applying an event. */
  @Public()
  @Post('webhooks/supabase')
  @HttpCode(204)
  async receive(@Req() request: Request): Promise<void> {
    const raw = request.body;
    const signature = request.get('X-Webhook-Signature') ?? '';
    if (
      !Buffer.isBuffer(raw) ||
      !verifyWebhook(
        raw,
        signature,
        this.config.getOrThrow<string>('SUPABASE_WEBHOOK_SECRET'),
      )
    )
      throw new UnauthorizedException();
    await this.accounts.receive(parseIdentityEvent(raw));
  }

  /** Return the profile belonging to the authenticated identity. */
  @Get('me')
  get(@Req() request: AuthenticatedRequest) {
    return this.accounts.get(request.auth.subject);
  }
  /** Update the authenticated identity's editable profile fields. */
  @Patch('me')
  update(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    return this.accounts.update(request.auth.subject, body);
  }
}
