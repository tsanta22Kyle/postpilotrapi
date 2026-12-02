import { Injectable, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createDatabase } from '../prisma/db.js';

@Injectable()
export class DatabaseService implements OnApplicationShutdown {
  readonly db;
  constructor(config: ConfigService) {
    this.db = createDatabase(config.getOrThrow<string>('DATABASE_URL'));
  }
  async onApplicationShutdown() {
    await this.db.close();
  }
}
