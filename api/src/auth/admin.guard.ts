import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ProjectsService } from '../projects/projects.service.js';
import { bearer } from './project-id.decorator.js';

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly projects: ProjectsService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const key = bearer(request.headers.authorization);
    const projectId = key && (await this.projects.findByAdminKey(key));
    if (!projectId) throw new UnauthorizedException();
    request.projectId = projectId;
    return true;
  }
}
