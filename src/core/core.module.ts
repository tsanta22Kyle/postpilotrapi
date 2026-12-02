import { Module, StandardSchemaValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { validateEnvironment } from './config.js';
import { DatabaseService } from './database.service.js';
import { ProblemFilter } from './problem.filter.js';

/** Application foundation module; feature-specific modules stay in their own folders. */
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnvironment }),
  ],
  providers: [
    DatabaseService,
    { provide: APP_PIPE, useClass: StandardSchemaValidationPipe },
    { provide: APP_FILTER, useClass: ProblemFilter },
  ],
  exports: [DatabaseService],
})
export class CoreModule {} // skipcq: JS-0327
