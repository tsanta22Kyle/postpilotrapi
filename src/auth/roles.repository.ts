import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../core/database.service.js';

@Injectable()
export class RolesRepository {
  constructor(private readonly database: DatabaseService) {}

  findActiveRole(subject: string) {
    return this.database.db.orm.public.BusinessUser.where({
      subject,
      deleted: false,
    }).first();
  }
}
