import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ProjectsService } from '../projects/projects.service.js';
import { bearer } from './project-id.decorator.js';

@Injectable()
export class ClientGuard implements CanActivate {
  constructor(private readonly projects: ProjectsService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    // EventSource cannot send headers, so the stream passes the key as ?key=
    const key = bearer(request.headers.authorization) || request.query.key;
    const projectId =
      typeof key === 'string' &&
      key &&
      (await this.projects.findByClientKey(key));
    if (!projectId) throw new UnauthorizedException();
    request.projectId = projectId;
    return true;
  }
}
