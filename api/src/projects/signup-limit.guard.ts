import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common';
import { type AppConfig, CONFIG } from '../config.js';

const WINDOW_MS = 60 * 60 * 1000;

// Per-instance and in memory, which is fine for what it protects: anyone can
// create a project, and this just stops one address from creating thousands.
@Injectable()
export class SignupLimitGuard implements CanActivate {
  private readonly seen = new Map<string, { count: number; resetAt: number }>();

  constructor(@Inject(CONFIG) private readonly config: AppConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const ip: string = context.switchToHttp().getRequest().ip ?? 'unknown';
    const now = Date.now();
    if (this.seen.size > 10_000) {
      for (const [key, entry] of this.seen) {
        if (entry.resetAt <= now) this.seen.delete(key);
      }
    }
    let entry = this.seen.get(ip);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + WINDOW_MS };
      this.seen.set(ip, entry);
    }
    entry.count += 1;
    if (entry.count > this.config.signupsPerHour) {
      throw new HttpException(
        'Too many projects created from this address, try again later',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return true;
  }
}
