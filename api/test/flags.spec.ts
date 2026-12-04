import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { AppConfig } from '../src/config.js';
import { Database } from '../src/db/database.js';
import { ProjectsService } from '../src/projects/projects.service.js';
import { openStream, startApp } from './helpers.js';

interface Project {
  id: string;
  adminKey: string;
  clientKey: string;
}

describe('feature flags API', () => {
  const apps: NestExpressApplication[] = [];
  const streams: Array<{ close(): void }> = [];
  let app: NestExpressApplication;
  let db: Database;

  async function boot(overrides: Partial<AppConfig> = {}) {
    const instance = await startApp(overrides);
    apps.push(instance);
    return instance;
  }
  async function stream(instance: NestExpressApplication, key: string) {
    const opened = await openStream(instance, key);
    streams.push(opened);
    return opened;
  }

  const api = (instance = app) => request(instance.getHttpServer());
  const bearer = (key: string) => ['Authorization', `Bearer ${key}`] as const;

  async function createProject(withSampleFlags = false): Promise<Project> {
    const response = await api()
      .post('/api/projects')
      .send({ withSampleFlags })
      .expect(201);
    return response.body;
  }
  async function createFlag(project: Project, body: object) {
    const response = await api()
      .post('/api/flags')
      .set(...bearer(project.adminKey))
      .send(body)
      .expect(201);
    return response.body;
  }
  function patchFlag(
    project: Project,
    key: string,
    body: object,
    instance = app,
  ) {
    return api(instance)
      .patch(`/api/flags/${key}`)
      .set(...bearer(project.adminKey))
      .send(body);
  }

  beforeEach(async () => {
    app = await boot();
    db = app.get(Database);
    await db.query('TRUNCATE projects CASCADE');
  });

  afterEach(async () => {
    for (const opened of streams.splice(0)) opened.close();
    await Promise.all(apps.splice(0).map((instance) => instance.close()));
  });

  describe('projects', () => {
    it('creates a project with two keys and stores the admin key hashed', async () => {
      const project = await createProject();
      expect(project.adminKey).toMatch(/^admin_[\w-]{32}$/);
      expect(project.clientKey).toMatch(/^client_[\w-]{32}$/);

      const { rows } = await db.query('SELECT * FROM projects');
      expect(JSON.stringify(rows)).not.toContain(project.adminKey);

      await api()
        .get('/api/flags')
        .set(...bearer(project.adminKey))
        .expect(200, []);
    });

    it('can start with the sample flags', async () => {
      const project = await createProject(true);
      const flags = await api()
        .get('/api/flags')
        .set(...bearer(project.adminKey))
        .expect(200);
      expect(flags.body.map((flag: any) => flag.key)).toEqual([
        'new-checkout',
        'free-shipping-banner',
        'pro-discount',
        'recommendations',
      ]);
    });

    it('limits how many projects one address can create', async () => {
      app = await boot({ signupsPerHour: 3 });
      for (let n = 0; n < 3; n += 1) await createProject();
      await api().post('/api/projects').send({}).expect(429);
    });

    it('purges projects nobody has used for a while', async () => {
      app = await boot({ projectTtlDays: 7 });
      const idle = await createProject(true);
      const active = await createProject();
      await db.query(
        `UPDATE projects SET last_seen_at = now() - interval '8 days' WHERE id = $1`,
        [idle.id],
      );

      expect(await app.get(ProjectsService).purgeIdle()).toBe(1);

      await api()
        .get('/api/flags')
        .set(...bearer(idle.adminKey))
        .expect(401);
      await api()
        .get('/api/flags')
        .set(...bearer(active.adminKey))
        .expect(200);
      const left = await db.query('SELECT count(*)::int AS n FROM flags');
      expect(left.rows[0].n).toBe(0);
    });
  });

  describe('auth', () => {
    it('rejects missing, wrong and client keys on the admin API', async () => {
      const project = await createProject();
      await api().get('/api/flags').expect(401);
      await api()
        .get('/api/flags')
        .set(...bearer('admin_nope'))
        .expect(401);
      await api()
        .get('/api/flags')
        .set(...bearer(project.clientKey))
        .expect(401);
    });

    it('does not accept the admin key on the SDK API', async () => {
      const project = await createProject();
      await api()
        .get('/api/sdk/flags')
        .set(...bearer(project.adminKey))
        .expect(401);
      await api().get('/api/sdk/flags').expect(401);
    });

    it('keeps projects apart', async () => {
      const mine = await createProject();
      const theirs = await createProject();
      await createFlag(mine, { key: 'beta', name: 'Beta' });
      await createFlag(theirs, { key: 'beta', name: 'Their beta' });

      await patchFlag(theirs, 'beta', { version: 1, enabled: true }).expect(
        200,
      );
      await api()
        .delete('/api/flags/beta')
        .set(...bearer(theirs.adminKey))
        .expect(204);

      const flag = await api()
        .get('/api/flags/beta')
        .set(...bearer(mine.adminKey))
        .expect(200);
      expect(flag.body).toMatchObject({
        name: 'Beta',
        enabled: false,
        version: 1,
      });
    });
  });

  describe('flags', () => {
    let project: Project;
    beforeEach(async () => {
      project = await createProject();
    });

    it('creates a flag with safe defaults', async () => {
      const flag = await createFlag(project, { key: 'beta', name: 'Beta' });
      expect(flag).toMatchObject({
        key: 'beta',
        name: 'Beta',
        description: '',
        enabled: false,
        rollout: 100,
        rules: [],
        version: 1,
      });
    });

    it('refuses a duplicate key', async () => {
      await createFlag(project, { key: 'beta', name: 'Beta' });
      await api()
        .post('/api/flags')
        .set(...bearer(project.adminKey))
        .send({ key: 'beta', name: 'Again' })
        .expect(409);
    });

    it('validates input', async () => {
      const post = (body: object) =>
        api()
          .post('/api/flags')
          .set(...bearer(project.adminKey))
          .send(body);
      await post({ key: 'Not A Slug', name: 'x' }).expect(400);
      await post({ key: 'ok', name: '' }).expect(400);
      await post({ key: 'ok', name: 'x', rollout: 101 }).expect(400);
      await post({ key: 'ok', name: 'x', rollout: 12.5 }).expect(400);
      await post({ key: 'ok', name: 'x', unknown: true }).expect(400);
      await post({
        key: 'ok',
        name: 'x',
        rules: [{ attribute: 'plan', op: 'like', values: ['pro'] }],
      }).expect(400);
      await post({
        key: 'ok',
        name: 'x',
        rules: [{ attribute: 'plan', op: 'in', values: [] }],
      }).expect(400);
    });

    it('updates only the fields that were sent', async () => {
      await createFlag(project, {
        key: 'beta',
        name: 'Beta',
        description: 'old',
        rollout: 10,
      });
      const updated = await patchFlag(project, 'beta', {
        version: 1,
        enabled: true,
        rules: [{ attribute: 'plan', op: 'in', values: ['pro'] }],
      }).expect(200);
      expect(updated.body).toMatchObject({
        name: 'Beta',
        description: 'old',
        rollout: 10,
        enabled: true,
        rules: [{ attribute: 'plan', op: 'in', values: ['pro'] }],
        version: 2,
      });
    });

    it('rejects an update made against an old version', async () => {
      await createFlag(project, { key: 'beta', name: 'Beta' });
      await patchFlag(project, 'beta', { version: 1, rollout: 50 }).expect(200);

      const stale = await patchFlag(project, 'beta', {
        version: 1,
        enabled: true,
      }).expect(409);

      // the response carries the current state so the client can retry
      expect(stale.body.current).toMatchObject({
        version: 2,
        rollout: 50,
        enabled: false,
      });
    });

    it('lets only one of two simultaneous updates win', async () => {
      await createFlag(project, { key: 'beta', name: 'Beta' });
      const results = await Promise.all(
        [10, 20, 30, 40].map((rollout) =>
          patchFlag(project, 'beta', { version: 1, rollout }),
        ),
      );
      expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
        200, 409, 409, 409,
      ]);
    });

    it('enforces the flag limit', async () => {
      app = await boot({ maxFlagsPerProject: 2 });
      project = await createProject();
      await createFlag(project, { key: 'one', name: 'One' });
      await createFlag(project, { key: 'two', name: 'Two' });
      await api()
        .post('/api/flags')
        .set(...bearer(project.adminKey))
        .send({ key: 'three', name: 'Three' })
        .expect(422);
    });

    it('keeps a history of every change, newest first', async () => {
      await createFlag(project, { key: 'beta', name: 'Beta' });
      await patchFlag(project, 'beta', { version: 1, enabled: true }).expect(
        200,
      );
      await api()
        .delete('/api/flags/beta')
        .set(...bearer(project.adminKey))
        .expect(204);

      const history = await api()
        .get('/api/flags/beta/history')
        .set(...bearer(project.adminKey))
        .expect(200);
      expect(
        history.body.map((change: any) => [
          change.action,
          change.before?.enabled ?? null,
          change.after?.enabled ?? null,
        ]),
      ).toEqual([
        ['deleted', true, null],
        ['updated', false, true],
        ['created', null, false],
      ]);
    });

    it('answers 404 for a flag that does not exist', async () => {
      const key = bearer(project.adminKey);
      await api()
        .get('/api/flags/nope')
        .set(...key)
        .expect(404);
      await patchFlag(project, 'nope', { version: 1 }).expect(404);
      await api()
        .delete('/api/flags/nope')
        .set(...key)
        .expect(404);
    });
  });

  describe('SDK polling', () => {
    it('serves the evaluation fields only, with an ETag', async () => {
      const project = await createProject();
      await createFlag(project, {
        key: 'beta',
        name: 'Beta',
        description: 'internal note',
        enabled: true,
        rollout: 30,
      });

      const first = await api()
        .get('/api/sdk/flags')
        .set(...bearer(project.clientKey))
        .expect(200);
      expect(first.body).toEqual({
        version: 1,
        flags: [{ key: 'beta', enabled: true, rollout: 30, rules: [] }],
      });
      expect(first.headers.etag).toBe('"1"');

      await api()
        .get('/api/sdk/flags')
        .set(...bearer(project.clientKey))
        .set('If-None-Match', first.headers.etag)
        .expect(304);

      await patchFlag(project, 'beta', { version: 1, rollout: 60 }).expect(200);
      const second = await api()
        .get('/api/sdk/flags')
        .set(...bearer(project.clientKey))
        .set('If-None-Match', first.headers.etag)
        .expect(200);
      expect(second.headers.etag).toBe('"2"');
      expect(second.body.flags[0].rollout).toBe(60);
    });

    it('returns an empty list for a project with no flags', async () => {
      const project = await createProject();
      await api()
        .get('/api/sdk/flags')
        .set(...bearer(project.clientKey))
        .expect(200, { version: 0, flags: [] });
    });
  });

  describe('SDK stream', () => {
    it('sends the current flags on connect, then every change', async () => {
      const project = await createProject();
      await createFlag(project, { key: 'beta', name: 'Beta' });
      const events = await stream(app, project.clientKey);
      expect(events.status).toBe(200);

      expect(await events.next()).toEqual({
        version: 1,
        flags: [{ key: 'beta', enabled: false, rollout: 100, rules: [] }],
      });

      await patchFlag(project, 'beta', { version: 1, enabled: true }).expect(
        200,
      );
      expect(await events.next()).toMatchObject({
        version: 2,
        flags: [{ key: 'beta', enabled: true }],
      });

      await api()
        .delete('/api/flags/beta')
        .set(...bearer(project.adminKey))
        .expect(204);
      expect(await events.next()).toEqual({ version: 3, flags: [] });
    });

    it('reaches a stream held by another instance', async () => {
      const other = await boot();
      const project = await createProject();
      await createFlag(project, { key: 'beta', name: 'Beta' });
      const events = await stream(other, project.clientKey);
      await events.next();

      // written through `app`, delivered by `other`
      await patchFlag(project, 'beta', { version: 1, rollout: 5 }).expect(200);

      expect((await events.next()).flags[0].rollout).toBe(5);
    });

    it('does not leak changes to other projects', async () => {
      const mine = await createProject();
      const theirs = await createProject();
      await createFlag(mine, { key: 'beta', name: 'Beta' });
      const events = await stream(app, mine.clientKey);
      await events.next();

      await createFlag(theirs, { key: 'secret', name: 'Secret' });
      await patchFlag(mine, 'beta', { version: 1, enabled: true }).expect(200);

      const update = await events.next();
      expect(update.flags.map((flag) => flag.key)).toEqual(['beta']);
    });

    it('stays quiet when a request is rejected', async () => {
      const project = await createProject();
      await createFlag(project, { key: 'beta', name: 'Beta' });
      const events = await stream(app, project.clientKey);
      await events.next();

      await api()
        .post('/api/flags')
        .set(...bearer(project.adminKey))
        .send({ key: 'beta', name: 'Duplicate' })
        .expect(409);
      await patchFlag(project, 'beta', { version: 1, enabled: true }).expect(
        200,
      );

      expect((await events.next()).version).toBe(2);
    });

    const listeners = async () => {
      const { rows } = await db.query(
        `SELECT count(*)::int AS n FROM pg_stat_activity
         WHERE query = 'LISTEN flags_changed' AND datname = current_database()`,
      );
      return rows[0].n as number;
    };

    it('holds a LISTEN connection only while streams are open', async () => {
      const project = await createProject();
      await vi.waitFor(async () => expect(await listeners()).toBe(0));

      const events = await stream(app, project.clientKey);
      await events.next();
      expect(await listeners()).toBe(1);

      events.close();
      await vi.waitFor(async () => expect(await listeners()).toBe(0));
    });

    it('recovers when the database drops the LISTEN connection', async () => {
      const project = await createProject();
      await createFlag(project, { key: 'beta', name: 'Beta' });
      const events = await stream(app, project.clientKey);
      await events.next();

      // what a scale-to-zero database does when it suspends
      await db.query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
         WHERE query = 'LISTEN flags_changed' AND datname = current_database()`,
      );
      // after reconnecting, every stream gets the current state again
      await events.next();

      await patchFlag(project, 'beta', { version: 1, enabled: true }).expect(
        200,
      );
      expect((await events.next()).flags[0].enabled).toBe(true);
    });

    it('caps the number of open streams per project', async () => {
      app = await boot({ maxStreamsPerProject: 2 });
      const project = await createProject();
      await (await stream(app, project.clientKey)).next();
      await (await stream(app, project.clientKey)).next();
      expect((await stream(app, project.clientKey)).status).toBe(429);
    });

    it('requires a client key', async () => {
      expect((await stream(app, 'client_nope')).status).toBe(401);
    });

    it('shuts down cleanly with streams still open', async () => {
      const project = await createProject();
      const events = await stream(app, project.clientKey);
      await events.next();

      await app.close();
      apps.splice(apps.indexOf(app), 1);

      await expect(events.next()).rejects.toThrow();
    });
  });
});
