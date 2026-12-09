import { Module } from '@nestjs/common';
import { CoreModule } from '../core/core.module.js';
import { AccountController } from './account.controller.js';
import { AccountService } from './account.service.js';
import { AccountRepository } from './account.repository.js';

@Module({
  imports: [CoreModule],
  controllers: [AccountController],
  providers: [AccountService, AccountRepository],
  exports: [AccountService],
})
export class AccountModule {} // skipcq: JS-0327
