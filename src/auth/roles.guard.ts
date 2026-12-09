import {
  CanActivate,
  ExecutionContext,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesRepository } from './roles.repository.js';
export type PlatformRole = 'USER' | 'ADMIN';
export const Roles = (...roles: PlatformRole[]) =>
  SetMetadata('platformRoles', roles);
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly rolesRepository: RolesRepository,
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
    const user = await this.rolesRepository.findActiveRole(subject);
    return user ? roles.includes(user.role as PlatformRole) : false;
  }
}
