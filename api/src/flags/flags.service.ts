import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type pg from 'pg';
import { type AppConfig, CONFIG } from '../config.js';
import { Database } from '../db/database.js';
import type { CreateFlagDto, UpdateFlagDto } from './flags.dto.js';

export const FLAGS_CHANNEL = 'flags_changed';

const COLUMNS = `key, name, description, enabled, rollout, rules, version,
  created_at AS "createdAt", updated_at AS "updatedAt"`;

type Queryable = Pick<pg.PoolClient, 'query'>;

// the part of a flag that goes into the change history
function audited(flag: Record<string, unknown>) {
  const { name, description, enabled, rollout, rules } = flag;
  return { name, description, enabled, rollout, rules };
}

@Injectable()
export class FlagsService {
  constructor(
    private readonly db: Database,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {}

  async list(projectId: string) {
    const result = await this.db.query(
      `SELECT ${COLUMNS} FROM flags WHERE project_id = $1 ORDER BY created_at, key`,
      [projectId],
    );
    return result.rows;
  }

  async get(projectId: string, key: string) {
    const result = await this.db.query(
      `SELECT ${COLUMNS} FROM flags WHERE project_id = $1 AND key = $2`,
      [projectId, key],
    );
    if (result.rowCount === 0) throw new NotFoundException();
    return result.rows[0];
  }

  create(projectId: string, dto: CreateFlagDto) {
    return this.db.transaction((tx) => this.insert(tx, projectId, dto));
  }

  // also used when seeding a new project, inside that transaction
  async insert(tx: Queryable, projectId: string, dto: CreateFlagDto) {
    // lock the project row so two concurrent creates cannot both slip under the limit
    await tx.query('SELECT 1 FROM projects WHERE id = $1 FOR UPDATE', [
      projectId,
    ]);
    const count = await tx.query(
      'SELECT count(*)::int AS n FROM flags WHERE project_id = $1',
      [projectId],
    );
    if (count.rows[0].n >= this.config.maxFlagsPerProject) {
      throw new UnprocessableEntityException(
        `A project can have at most ${this.config.maxFlagsPerProject} flags`,
      );
    }
    const inserted = await tx.query(
      `INSERT INTO flags (project_id, key, name, description, enabled, rollout, rules)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (project_id, key) DO NOTHING
       RETURNING ${COLUMNS}`,
      [
        projectId,
        dto.key,
        dto.name,
        dto.description ?? '',
        dto.enabled ?? false,
        dto.rollout ?? 100,
        JSON.stringify(dto.rules ?? []),
      ],
    );
    if (inserted.rowCount === 0) {
      throw new ConflictException(`Flag "${dto.key}" already exists`);
    }
    const flag = inserted.rows[0];
    await this.changed(tx, projectId, dto.key, 'created', null, flag);
    return flag;
  }

  async update(projectId: string, key: string, dto: UpdateFlagDto) {
    return this.db.transaction(async (tx) => {
      const found = await tx.query(
        `SELECT ${COLUMNS} FROM flags WHERE project_id = $1 AND key = $2 FOR UPDATE`,
        [projectId, key],
      );
      const current = found.rows[0];
      if (!current) throw new NotFoundException();
      if (current.version !== dto.version) {
        throw new ConflictException({
          message: 'This flag was changed since you loaded it',
          current,
        });
      }
      const updated = await tx.query(
        `UPDATE flags
         SET name = $3, description = $4, enabled = $5, rollout = $6, rules = $7,
             version = version + 1, updated_at = now()
         WHERE project_id = $1 AND key = $2
         RETURNING ${COLUMNS}`,
        [
          projectId,
          key,
          dto.name ?? current.name,
          dto.description ?? current.description,
          dto.enabled ?? current.enabled,
          dto.rollout ?? current.rollout,
          JSON.stringify(dto.rules ?? current.rules),
        ],
      );
      const flag = updated.rows[0];
      await this.changed(tx, projectId, key, 'updated', current, flag);
      return flag;
    });
  }

  async remove(projectId: string, key: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const deleted = await tx.query(
        `DELETE FROM flags WHERE project_id = $1 AND key = $2 RETURNING ${COLUMNS}`,
        [projectId, key],
      );
      if (deleted.rowCount === 0) throw new NotFoundException();
      await this.changed(tx, projectId, key, 'deleted', deleted.rows[0], null);
    });
  }

  async history(projectId: string, key: string) {
    const result = await this.db.query(
      `SELECT id, action, before, after, created_at AS "createdAt"
       FROM flag_changes
       WHERE project_id = $1 AND flag_key = $2
       ORDER BY id DESC
       LIMIT 50`,
      [projectId, key],
    );
    return result.rows;
  }

  // what SDKs get: only the fields needed to evaluate
  async snapshot(projectId: string) {
    const result = await this.db.query(
      `SELECT p.version,
              coalesce(
                json_agg(json_build_object(
                  'key', f.key, 'enabled', f.enabled, 'rollout', f.rollout, 'rules', f.rules
                ) ORDER BY f.key) FILTER (WHERE f.id IS NOT NULL),
                '[]'
              ) AS flags
       FROM projects p
       LEFT JOIN flags f ON f.project_id = p.id
       WHERE p.id = $1
       GROUP BY p.id`,
      [projectId],
    );
    const row = result.rows[0];
    return { version: Number(row.version), flags: row.flags };
  }

  async version(projectId: string): Promise<number> {
    const result = await this.db.query(
      'SELECT version FROM projects WHERE id = $1',
      [projectId],
    );
    return Number(result.rows[0].version);
  }

  // History row, version bump and NOTIFY all ride on the caller's transaction.
  // Postgres only delivers the notification on commit, so listeners never see
  // a change that was rolled back.
  private async changed(
    tx: Queryable,
    projectId: string,
    key: string,
    action: 'created' | 'updated' | 'deleted',
    before: Record<string, unknown> | null,
    after: Record<string, unknown> | null,
  ) {
    await tx.query(
      `INSERT INTO flag_changes (project_id, flag_key, action, before, after)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        projectId,
        key,
        action,
        before && JSON.stringify(audited(before)),
        after && JSON.stringify(audited(after)),
      ],
    );
    await tx.query('UPDATE projects SET version = version + 1 WHERE id = $1', [
      projectId,
    ]);
    await tx.query('SELECT pg_notify($1, $2)', [FLAGS_CHANNEL, projectId]);
  }
}
