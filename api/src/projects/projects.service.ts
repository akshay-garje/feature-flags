import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { type AppConfig, CONFIG } from '../config.js';
import { Database } from '../db/database.js';
import { FlagsService } from '../flags/flags.service.js';
import { hashKey, newKey } from './keys.js';
import { SAMPLE_FLAGS } from './sample-flags.js';

const HOUR = 60 * 60 * 1000;

@Injectable()
export class ProjectsService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(ProjectsService.name);
  private purgeTimer?: NodeJS.Timeout;

  constructor(
    private readonly db: Database,
    private readonly flags: FlagsService,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.projectTtlDays === 0) return;
    const purge = () =>
      this.purgeIdle().catch((error) =>
        this.logger.error('Purging idle projects failed', error),
      );
    // also on startup: on a host that sleeps when idle the hourly timer rarely fires
    void purge();
    this.purgeTimer = setInterval(purge, HOUR);
    this.purgeTimer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.purgeTimer);
  }

  async create(withSampleFlags: boolean) {
    const adminKey = newKey('admin');
    const clientKey = newKey('client');
    const id = await this.db.transaction(async (tx) => {
      const inserted = await tx.query(
        `INSERT INTO projects (admin_key_hash, client_key) VALUES ($1, $2) RETURNING id`,
        [hashKey(adminKey), clientKey],
      );
      const projectId: string = inserted.rows[0].id;
      if (withSampleFlags) {
        for (const flag of SAMPLE_FLAGS) {
          await this.flags.insert(tx, projectId, flag);
        }
      }
      return projectId;
    });
    return { id, adminKey, clientKey };
  }

  async findByAdminKey(key: string): Promise<string | undefined> {
    // doubles as the "last used" stamp for the purge, but at most one write an hour
    const result = await this.db.query(
      `WITH project AS (
         SELECT id, last_seen_at FROM projects WHERE admin_key_hash = $1
       ), touched AS (
         UPDATE projects SET last_seen_at = now()
         FROM project
         WHERE projects.id = project.id AND project.last_seen_at < now() - interval '1 hour'
       )
       SELECT id FROM project`,
      [hashKey(key)],
    );
    return result.rows[0]?.id;
  }

  async findByClientKey(key: string): Promise<string | undefined> {
    const result = await this.db.query(
      'SELECT id FROM projects WHERE client_key = $1',
      [key],
    );
    return result.rows[0]?.id;
  }

  async purgeIdle(): Promise<number> {
    const result = await this.db.query(
      `DELETE FROM projects WHERE last_seen_at < now() - $1::int * interval '1 day'`,
      [this.config.projectTtlDays],
    );
    return result.rowCount ?? 0;
  }
}
