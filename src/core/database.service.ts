import { Injectable, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createDatabase } from '../prisma/db.js';

/** Own the shared database client and close it during application shutdown. */
@Injectable()
export class DatabaseService implements OnApplicationShutdown {
  readonly db;
  constructor(config: ConfigService) {
    this.db = createDatabase(config.getOrThrow<string>('DATABASE_URL'));
  }
  /** Release database connections when Nest shuts down. */
  async onApplicationShutdown() {
    await this.db.close();
  }
}
