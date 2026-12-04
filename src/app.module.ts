import { Module } from '@nestjs/common';
import { createObserveModule } from '@nestjs/observe';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { CoreModule } from './core/core.module.js';
import { AuthModule } from './auth/auth.module.js';
import { AccountModule } from './account/account.module.js';
import { BrandsModule } from './brands/brands.module.js';
import { BrandContextModule } from './brand-context/brand-context.module.js';
import { BrandKitModule } from './brand-kit/brand-kit.module.js';
import { CampaignsModule } from './campaigns/campaigns.module.js';
import { PostsModule } from './posts/posts.module.js';
import { DesignsModule } from './designs/designs.module.js';
import { PlanningModule } from './planning/planning.module.js';
import { PublicationsModule } from './publications/publications.module.js';
import { GenerationsModule } from './generations/generations.module.js';
import { SocialAccountsModule } from './social-accounts/social-accounts.module.js';
import { LinkedInModule } from './linkedin/linkedin.module.js';
import { XModule } from './x/x.module.js';
import { PinterestModule } from './pinterest/pinterest.module.js';
import { TikTokModule } from './tiktok/tiktok.module.js';
import { AssetsModule } from './assets/assets.module.js';
import { QueuesModule } from './queues/queues.module.js';
import { PostgresJobStore } from './queues/postgres-job-store.js';
import { QUEUE_STORE } from './queues/queue.types.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();
const queuesModule = QueuesModule.register(
  { provide: QUEUE_STORE, useClass: PostgresJobStore },
  [CoreModule],
);

@Module({
  imports: [
    CoreModule,
    AuthModule,
    AccountModule,
    BrandsModule,
    BrandContextModule,
    BrandKitModule,
    CampaignsModule,
    PostsModule,
    DesignsModule,
    PlanningModule,
    PublicationsModule,
    GenerationsModule,
    ...(process.env.SOCIAL_ACCOUNTS_ENABLED === 'true'
      ? [
          SocialAccountsModule,
          ...(process.env.LINKEDIN_ENABLED === 'true' ? [LinkedInModule] : []),
          ...(process.env.X_ENABLED === 'true' ? [XModule] : []),
          ...(process.env.PINTEREST_ENABLED === 'true'
            ? [PinterestModule]
            : []),
          ...(process.env.TIKTOK_ENABLED === 'true' ? [TikTokModule] : []),
        ]
      : []),
    ...(process.env.ASSETS_ENABLED === 'true'
      ? [AssetsModule.register(queuesModule)]
      : process.env.QUEUES_ENABLED === 'true'
        ? [queuesModule]
        : []),
    // Distributed tracing, auto-correlated logs, request/job metrics, error
    // telemetry, alarms, and more — out of the box. Sign up at https://observe.nestjs.com,
    // then run `npx @nestjs/observe link` to write your key pair into .env.
    ObserveModule.forRoot({
      appKey: process.env.OBSERVE_APP_KEY ?? 'YOUR_APP_KEY',
      appSecret: process.env.OBSERVE_APP_SECRET ?? 'YOUR_APP_SECRET',
      serviceId: 'postpilotrapi',
    }),
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
