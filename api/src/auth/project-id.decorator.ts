import { createParamDecorator, type ExecutionContext } from '@nestjs/common';

// set by AdminGuard / ClientGuard
export const ProjectId = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string =>
    context.switchToHttp().getRequest().projectId,
);

export function bearer(header: string | undefined): string {
  return header?.startsWith('Bearer ') ? header.slice(7) : '';
}
