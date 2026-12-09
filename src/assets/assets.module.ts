import { DynamicModule, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BrandsModule } from '../brands/brands.module.js';
import { CoreModule } from '../core/core.module.js';
import { AssetsController } from './assets.controller.js';
import { AssetsService } from './assets.service.js';
import { AssetsRepository } from './assets.repository.js';
import { AssetsWorkerRepository } from './assets-worker.repository.js';
import { B2Storage } from './storage/b2-storage.js';
import { AssetsProcessor } from './assets.processor.js';
import { AssetsCleanupRecovery } from './assets-cleanup-recovery.js';

@Module({})
// Nest dynamic modules use static registration methods. skipcq: JS-0327
export class AssetsModule {
  static register(queueModule: DynamicModule): DynamicModule {
    return {
      module: AssetsModule,
      imports: [CoreModule, BrandsModule, queueModule],
      controllers: [AssetsController],
      providers: [
        AssetsService,
        AssetsRepository,
        AssetsWorkerRepository,
        AssetsProcessor,
        AssetsCleanupRecovery,
        {
          provide: B2Storage,
          inject: [ConfigService],
          useFactory: (config: ConfigService) =>
            B2Storage.create({
              endpoint: config.getOrThrow<string>('B2_ENDPOINT'),
              region: config.getOrThrow<string>('B2_REGION'),
              bucket: config.getOrThrow<string>('B2_BUCKET'),
              accessKeyId: config.getOrThrow<string>('B2_KEY_ID'),
              secretAccessKey: config.getOrThrow<string>('B2_APPLICATION_KEY'),
            }),
        },
      ],
      exports: [AssetsService, AssetsProcessor],
    };
  }
}
