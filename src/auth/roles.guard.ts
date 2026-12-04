import {
  CanActivate,
  ExecutionContext,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DatabaseService } from '../core/database.service.js';
export type PlatformRole = 'USER' | 'ADMIN';
export const Roles = (...roles: PlatformRole[]) =>
  SetMetadata('platformRoles', roles);
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly database: DatabaseService,
  ) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>('public', targets))
      return true;
    const roles = this.reflector.getAllAndOverride<PlatformRole[]>(
      'platformRoles',
      targets,
    ) ?? ['USER', 'ADMIN'];
    const subject = context
      .switchToHttp()
      .getRequest<{ auth?: { subject: string } }>().auth?.subject;
    if (!subject) return false;
    const user = await this.database.db.orm.public.BusinessUser.where({
      subject,
      deleted: false,
    }).first();
    return !!user && roles.includes(user.role as PlatformRole);
  }
}
