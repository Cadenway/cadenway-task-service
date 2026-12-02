import { execFileSync } from 'node:child_process';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';

import {
  CreateSpaceInternalResponse,
  CreateSubtaskInternalResponse,
  CreateTaskInternalResponse,
  GetIntakeFormConfigurationInternalResponse,
  GetOrganizationCountsInternalResponse,
} from '@cadenway/contracts/validators/internal/task-service';
import {
  createApplication,
  InternalTokenSigner,
  loadConfig,
  runWithOrganizationContext,
} from '@cadenway/nest-common';
import type { Ed25519PublicJwk } from '@cadenway/nest-common';
import { TenantTransactionRunner } from '@cadenway/nest-common/database';
import { JobScheduler } from '@cadenway/nest-jobs/runtime';
import type { NestExpressApplication } from '@nestjs/platform-express';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { AppModule } from '../src/app.module.js';
import { appConfigSchema } from '../src/config/app-config.js';
import { RECOVER_DELETED_ORGANIZATIONS_QUEUE } from '../src/config/job-queues.js';
import { EraseOrganization } from '../src/modules/organization-deletion/application/use-cases/commands/erasure/erase-organization/erase-organization.use-case.js';
import { RecoverDeletedOrganizations } from '../src/modules/organization-deletion/application/use-cases/commands/recovery/recover-deleted-organizations/recover-deleted-organizations.use-case.js';
import { SqlOrganizationDataEraser } from '../src/modules/organization-deletion/infrastructure/persistence/drizzle/repositories/erasure/sql-organization-data-eraser.repository.js';
import { mirrorCurrentMembership } from './support/current-membership.fixture.js';

// The deletion of an organization by organization-service, on a disposable PostgreSQL and NATS
// started from compose.dev.yaml (whose NATS grants hold the three deletion consumers), with
// `TASK_ORGANIZATION_DELETION_ENABLED` on. The deletion events are published to `EVENTS` with the
// `admin` user of the `nats-streams` container, as the relay of organization-service would, and a
// local HTTP server plays the tombstone export of organization-service.

const project = `task-organization-deletion-test-${String(process.pid)}`;
const composeFile = resolve(process.cwd(), 'compose.dev.yaml');
const waitOptions = { timeout: 60_000, interval: 250 } as const;

/** Atelier Nord, whose deletion is scheduled, cancelled, scheduled again, then carried out. */
const atelierNord = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e10';
/** Studio Pivot, which nobody deletes: its data must stay. */
const studioPivot = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e20';
/** An organization whose erasure is interrupted, then resumed. */
const resumedOrganization = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e30';
/** An organization whose deletion only the tombstone export reports. */
const recoveredOrganization = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e40';
/** An organization whose public form races the scheduling of its deletion. */
const intakeRaceOrganization = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e50';
/** An organization whose member event races its final deletion. */
const memberRaceOrganization = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e60';
/** An organization whose cancellation event was missed. */
const missedCancellationOrganization = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e70';
/** An organization whose deletion is still pending. */
const recentlyDueOrganization = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e80';
/** An organization whose stop has no trustworthy deadline. */
const staleDeadlineOrganization = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e90';

const dayMs = 86_400_000;

/** Camille Martin (CM), owner of every organization of the spec. */
const camille = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e11';
/** Hugo Dubois (HD), admin of Atelier Nord. */
const hugo = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e12';
/** An account no organization holds. */
const stranger = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e19';

/** Tables with an `organization_id` the erasure keeps. */
const keptTables = ['organization_deletions', 'outbox_events'];

function compose(...args: string[]): string {
  return execFileSync(
    'docker',
    ['compose', '--project-name', project, '--file', composeFile, ...args],
    {
      encoding: 'utf8',
      env: { ...process.env, DEV_POSTGRES_PORT: '0', DEV_NATS_PORT: '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
}

interface ConsumerInfo {
  readonly delivered: { readonly consumer_seq: number };
  readonly ack_floor: { readonly consumer_seq: number };
  readonly num_ack_pending: number;
  readonly num_pending: number;
}

function consumerInfo(handler: string): ConsumerInfo {
  return JSON.parse(
    compose(
      'exec',
      '-T',
      'nats-streams',
      'nats',
      'consumer',
      'info',
      'EVENTS',
      `task-service__${handler}`,
      '--json',
    ),
  ) as ConsumerInfo;
}

/** Publishes an event as organization-service would and waits until its consumer acknowledged it. */
async function deliver(handler: string, event: string, payload: object): Promise<void> {
  const before = consumerInfo(handler).delivered.consumer_seq;
  compose(
    'exec',
    '-T',
    'nats-streams',
    'nats',
    'pub',
    '--jetstream',
    '--header',
    `Nats-Msg-Id:${randomUUID()}`,
    `evt.${event}`,
    JSON.stringify(payload),
  );
  await vi.waitFor(() => {
    const info = consumerInfo(handler);
    expect(info.delivered.consumer_seq).toBeGreaterThan(before);
    expect(info.ack_floor.consumer_seq).toBe(info.delivered.consumer_seq);
    expect(info.num_ack_pending).toBe(0);
    expect(info.num_pending).toBe(0);
  }, waitOptions);
}

const deletionId = '019a7a10-2b3c-7d4e-8f5a-6b7c8d9e0f11';

function deletionEvent(
  kind: 'scheduled' | 'cancelled' | 'deleted',
  organizationId: string,
  deletionSequence: number,
  deleteAt: Date = new Date(Date.now() + 30 * dayMs),
): readonly [string, string, object] {
  const common = {
    id: randomUUID(),
    occurredAt: new Date().toISOString(),
    organizationId,
    version: deletionSequence + 4,
    deletionId,
    deletionSequence,
  };
  switch (kind) {
    case 'scheduled':
      return [
        'organization-deletion-scheduled',
        'organization.deletion-scheduled.v1',
        {
          ...common,
          actor: { type: 'user', id: camille },
          deleteAt: deleteAt.toISOString(),
          organization: { name: 'Atelier Nord' },
        },
      ];
    case 'cancelled':
      return [
        'organization-deletion-cancelled',
        'organization.deletion-cancelled.v1',
        { ...common, actor: { type: 'user', id: camille } },
      ];
    case 'deleted':
      return [
        'organization-deleted',
        'organization.deleted.v1',
        {
          ...common,
          actor: { type: 'system', id: 'organization-service' },
          ownerUserId: camille,
          organization: { name: 'Atelier Nord' },
        },
      ];
  }
}

describe('organization deletion with PostgreSQL and NATS', () => {
  let app: NestExpressApplication | undefined;
  let db: pg.Pool | undefined;
  let signer: InternalTokenSigner;
  let exportServer: Server | undefined;
  /** Pages of the tombstone export, by cursor (`''` for the first). */
  const exportPages = new Map<string, object>();
  /** The cursors and tokens the export was read with. */
  const exportCalls: { cursor: string | null; authorization: string | undefined }[] = [];
  /** Pending-deletion pages and current-state answers supplied by organization-service. */
  const pendingPages = new Map<string, object>();
  const pendingCalls: (string | null)[] = [];
  const lookupCalls: string[][] = [];
  const lookupAnswers = new Map<string, object>();
  let pendingFailureCursor: string | null = null;
  let lookupStatus = 200;
  let listId: string;
  let publicKey: string;

  async function query<T extends pg.QueryResultRow>(
    sql: string,
    params: unknown[] = [],
  ): Promise<T[]> {
    if (db === undefined) throw new Error('Database did not start');
    const client = await db.connect();
    try {
      await client.query('begin');
      await client.query("select set_config('app.system_access', 'on', true)");
      const result = await client.query<T>(sql, params);
      await client.query('commit');
      return result.rows;
    } catch (error) {
      await client.query('rollback');
      throw error;
    } finally {
      client.release();
    }
  }

  async function send(
    method: 'get' | 'post' | 'patch' | 'delete',
    path: string,
    options: { body?: object; actor?: string; org?: string; system?: boolean } = {},
  ): Promise<request.Response> {
    if (app === undefined) throw new Error('Application did not start');
    const token = await signer.sign('task-service', {
      actor:
        options.system === true
          ? { type: 'system', id: null }
          : { type: 'user', id: options.actor ?? camille },
      organizationId: options.system === true ? null : (options.org ?? atelierNord),
    });
    let call = request(app.getHttpServer())[method](path).set('Authorization', `Bearer ${token}`);
    if (options.body !== undefined) call = call.send(options.body);
    return call;
  }

  /** Creates a space with a first list and three tasks (one a subtask) in an organization. */
  async function seed(org: string, prefix: string): Promise<string> {
    const space = await send('post', '/internal/v1/spaces', {
      org,
      body: { name: `Espace ${prefix}`, prefix, visibility: 'organization' },
    });
    expect(space.status, space.text).toBe(201);
    const firstList = CreateSpaceInternalResponse.parse(space.body as unknown).firstList.id;
    const keys: string[] = [];
    for (const name of ['Maquette SSO', 'Revue du sprint 14']) {
      const task = await send('post', `/internal/v1/lists/${firstList}/tasks`, {
        org,
        body: { name },
      });
      expect(task.status, task.text).toBe(201);
      keys.push(CreateTaskInternalResponse.parse(task.body as unknown).key);
    }
    const subtask = await send('post', `/internal/v1/tasks/${keys[0] ?? ''}/subtasks`, {
      org,
      body: { name: 'Écran de connexion' },
    });
    expect(subtask.status, subtask.text).toBe(201);
    const childKey = CreateSubtaskInternalResponse.parse(subtask.body as unknown).key;
    const time = await send('post', `/internal/v1/tasks/${childKey}/time-entries`, {
      org,
      body: { minutes: 30, workDate: '2026-11-20' },
    });
    expect(time.status, time.text).toBe(201);
    const trashed = await send('post', `/internal/v1/tasks/${keys[1] ?? ''}/trash`, {
      org,
      body: {},
    });
    expect(trashed.status, trashed.text).toBe(200);
    return firstList;
  }

  /** Counts the rows of an organization in every public table with an `organization_id`. */
  async function rowsOf(org: string): Promise<Record<string, number>> {
    const tables = await query<{ table_name: string }>(
      `select table_name from information_schema.columns
        where table_schema = 'public' and column_name = 'organization_id' order by table_name`,
    );
    const counts: Record<string, number> = {};
    for (const { table_name: table } of tables) {
      const [row] = await query<{ count: number }>(
        `select count(*)::int as count from "${table}" where organization_id = $1`,
        [org],
      );
      counts[table] = row?.count ?? 0;
    }
    return counts;
  }

  async function erased(org: string): Promise<void> {
    await vi.waitFor(async () => {
      const [state] = await query<{ erased_at: Date | null }>(
        'select erased_at from organization_deletions where organization_id = $1',
        [org],
      );
      expect(state?.erased_at).toBeInstanceOf(Date);
    }, waitOptions);
  }

  beforeAll(async () => {
    compose(
      'up',
      '--detach',
      '--wait',
      '--wait-timeout',
      '120',
      'postgres',
      'nats',
      'nats-streams',
    );
    const postgresPort = compose('port', 'postgres', '5432').trim().split(':').at(-1);
    const natsPort = compose('port', 'nats', '4222').trim().split(':').at(-1);
    if (postgresPort === undefined || natsPort === undefined)
      throw new Error('Missing Compose port');
    const migrationUrl = `postgres://task_migrator:task_migrator@127.0.0.1:${postgresPort}/task`;
    vi.stubEnv('MIGRATION_DATABASE_URL', migrationUrl);
    vi.resetModules();
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      await import('../src/migrate.js');
    } finally {
      log.mockRestore();
    }
    db = new pg.Pool({ connectionString: migrationUrl });
    for (const org of [
      atelierNord,
      studioPivot,
      resumedOrganization,
      recoveredOrganization,
      intakeRaceOrganization,
    ]) {
      await query(
        `insert into organization_members (organization_id,id,user_id,role,version)
         values ($1,$2,$3,'owner',1)`,
        [org, randomUUID(), camille],
      );
    }
    await query(
      `insert into organization_members (organization_id,id,user_id,role,version)
       values ($1,$2,$3,'admin',1)`,
      [atelierNord, randomUUID(), hugo],
    );

    exportServer = createServer((incoming: IncomingMessage, response: ServerResponse) => {
      const url = new URL(incoming.url ?? '/', 'http://localhost');
      if (url.pathname === '/internal/v1/deleted-organizations') {
        const cursor = url.searchParams.get('cursor');
        exportCalls.push({ cursor, authorization: incoming.headers.authorization });
        const page = exportPages.get(cursor ?? '') ?? { items: [], nextCursor: null };
        response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(page));
        return;
      }
      if (url.pathname === '/internal/v1/pending-organization-deletions') {
        const cursor = url.searchParams.get('cursor');
        pendingCalls.push(cursor);
        if (cursor !== null && cursor === pendingFailureCursor) {
          response.writeHead(503).end();
          return;
        }
        const page = pendingPages.get(cursor ?? '') ?? { items: [], nextCursor: null };
        response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(page));
        return;
      }
      if (
        url.pathname === '/internal/v1/organization-deletion-states/lookup' &&
        incoming.method === 'POST'
      ) {
        let body = '';
        incoming.setEncoding('utf8');
        incoming.on('data', (chunk: string) => {
          body += chunk;
        });
        incoming.on('end', () => {
          const parsed = JSON.parse(body) as { organizationIds: string[] };
          lookupCalls.push(parsed.organizationIds);
          if (lookupStatus !== 200) {
            response.writeHead(lookupStatus).end();
            return;
          }
          const items: object[] = [];
          const unknown: string[] = [];
          for (const id of parsed.organizationIds) {
            const item = lookupAnswers.get(id);
            if (item === undefined) unknown.push(id);
            else items.push(item);
          }
          response
            .writeHead(200, { 'content-type': 'application/json' })
            .end(JSON.stringify({ items, unknown }));
        });
        return;
      }
      response.writeHead(404).end();
    });
    await new Promise<void>((done) => exportServer?.listen(0, '127.0.0.1', done));
    const { port } = exportServer.address() as AddressInfo;

    const gatewayKey = generateKeyPairSync('ed25519').privateKey.export({ format: 'jwk' });
    const taskKey = generateKeyPairSync('ed25519').privateKey.export({ format: 'jwk' });
    if (
      gatewayKey.x === undefined ||
      gatewayKey.d === undefined ||
      taskKey.x === undefined ||
      taskKey.d === undefined
    )
      throw new Error('Missing test key material');
    const publicJwk: Ed25519PublicJwk = {
      kty: 'OKP',
      crv: 'Ed25519',
      x: gatewayKey.x,
      kid: 'deletion-test',
    };
    vi.stubEnv('PORT', '3013');
    vi.stubEnv('LOG_PRETTY', 'false');
    vi.stubEnv('TRASH_WRITES_ENABLED', 'true');
    vi.stubEnv('TASK_ORGANIZATION_DELETION_ENABLED', 'true');
    vi.stubEnv('ORGANIZATION_SERVICE_URL', `http://127.0.0.1:${String(port)}`);
    vi.stubEnv(
      'TASK_SERVICE_INTERNAL_TOKEN_PRIVATE_JWK',
      JSON.stringify({ kty: 'OKP', crv: 'Ed25519', x: taskKey.x, d: taskKey.d, kid: 'task-test' }),
    );
    vi.stubEnv('DATABASE_URL', `postgres://task_app:task_app@127.0.0.1:${postgresPort}/task`);
    vi.stubEnv('NATS_URL', `nats://127.0.0.1:${natsPort}`);
    vi.stubEnv('NATS_USER', 'task');
    vi.stubEnv('NATS_PASSWORD', 'task');
    vi.stubEnv('INTERNAL_TOKEN_AUDIENCE', 'task-service');
    vi.stubEnv('INTERNAL_TOKEN_TRUSTED_ISSUERS', JSON.stringify({ 'api-gateway': [publicJwk] }));
    const config = loadConfig(appConfigSchema);
    app = await createApplication(AppModule, {
      service: 'task-service',
      config,
      internalToken: {
        verifier: {
          audience: config.INTERNAL_TOKEN_AUDIENCE,
          trustedIssuers: config.INTERNAL_TOKEN_TRUSTED_ISSUERS,
        },
      },
      logDestination: { write: (): void => undefined },
    });
    await app.init();
    // The cases drive the recovery themselves: a scheduled run would overlap them.
    await app
      .get(JobScheduler)
      .unschedule(RECOVER_DELETED_ORGANIZATIONS_QUEUE, { key: 'every-ten-minutes' });
    await query('delete from pgboss.job where name = $1', [RECOVER_DELETED_ORGANIZATIONS_QUEUE]);
    mirrorCurrentMembership(app);
    signer = await InternalTokenSigner.create({
      issuer: 'api-gateway',
      privateJwk: { ...publicJwk, d: gatewayKey.d },
    });

    listId = await seed(atelierNord, 'CAD');
    await seed(studioPivot, 'PIV');
    const published = await send('post', `/internal/v1/lists/${listId}/intake-form/publish`);
    expect(published.status, published.text).toBe(200);
    const form = GetIntakeFormConfigurationInternalResponse.parse(published.body as unknown);
    if (form.publicKey === null) throw new Error('Publication has no public key');
    publicKey = form.publicKey;
  }, 300_000);

  afterAll(async () => {
    try {
      await app?.close();
      await db?.end();
      await new Promise<void>((done) => {
        if (exportServer === undefined) done();
        else
          exportServer.close(() => {
            done();
          });
      });
    } finally {
      vi.unstubAllEnvs();
      compose('down', '--volumes', '--remove-orphans');
    }
  }, 120_000);

  describe('the counts of the deletion impact', () => {
    it('counts the live spaces and tasks for the owner only, uncached', async () => {
      const owner = await send('get', '/internal/v1/organizations/current/counts');
      expect(owner.status, owner.text).toBe(200);
      expect(owner.headers['cache-control']).toBe('private, no-store');
      // Two tasks and a subtask, one of the tasks in the trash.
      expect(GetOrganizationCountsInternalResponse.parse(owner.body as unknown)).toEqual({
        spaces: 1,
        tasks: 2,
      });

      const admin = await send('get', '/internal/v1/organizations/current/counts', { actor: hugo });
      expect(admin.status, admin.text).toBe(403);
      expect(admin.body).toMatchObject({ code: 'organization.role-forbidden' });
      const outsider = await send('get', '/internal/v1/organizations/current/counts', {
        actor: stranger,
      });
      expect(outsider.status, outsider.text).toBe(404);
      expect(outsider.body).toMatchObject({ code: 'organization.not-found' });
    });
  });

  describe('the deletion events of Atelier Nord, ordered by deletionSequence', () => {
    const publicForm = (): Promise<request.Response> =>
      send('get', `/internal/v1/intake-forms/${publicKey}`, { system: true });

    it('ignores a scheduling that arrives after its own cancellation', async () => {
      await deliver(...deletionEvent('cancelled', atelierNord, 2));
      await deliver(...deletionEvent('scheduled', atelierNord, 1));

      expect(
        await query(
          'select applied_sequence, intake_stopped, deleted_at from organization_deletions where organization_id = $1',
          [atelierNord],
        ),
      ).toEqual([{ applied_sequence: 2, intake_stopped: false, deleted_at: null }]);
      expect((await publicForm()).status).toBe(200);
    });

    it('refuses the applicants of the public form from a newer scheduling until a newer cancellation', async () => {
      await deliver(...deletionEvent('scheduled', atelierNord, 3));
      const stopped = await publicForm();
      expect(stopped.status, stopped.text).toBe(404);
      expect(stopped.body).toMatchObject({ code: 'intake-form.not-found' });
      const submitted = await send('post', `/internal/v1/intake-forms/${publicKey}/submissions`, {
        system: true,
        body: { title: 'Accès SSO', contactEmail: 'prenom.nom@example.com' },
      });
      expect(submitted.status, submitted.text).toBe(404);

      await deliver(...deletionEvent('cancelled', atelierNord, 4));
      expect((await publicForm()).status).toBe(200);

      await deliver(...deletionEvent('scheduled', atelierNord, 5));
      expect((await publicForm()).status).toBe(404);
    });

    it('erases every tenant table of the organization at the final deletion, without task.purged.v1', async () => {
      const before = await rowsOf(atelierNord);
      expect(before.tasks).toBe(3);
      expect(before.intake_forms).toBe(1);
      expect(before.trash_entries).toBe(1);
      const studioBefore = await rowsOf(studioPivot);
      const purgedBefore = await query<{ count: number }>(
        `select count(*)::int as count from outbox_events
          where organization_id = $1 and event_name = 'task.purged.v1'`,
        [atelierNord],
      );

      await deliver(...deletionEvent('deleted', atelierNord, 6));
      await erased(atelierNord);

      const after = await rowsOf(atelierNord);
      for (const [table, count] of Object.entries(after)) {
        if (!keptTables.includes(table)) expect({ table, count }).toEqual({ table, count: 0 });
      }
      expect(after.organization_deletions).toBe(1);
      expect(
        await query<{ count: number }>(
          `select count(*)::int as count from outbox_events
            where organization_id = $1 and event_name = 'task.purged.v1'`,
          [atelierNord],
        ),
      ).toEqual(purgedBefore);
      expect(await rowsOf(studioPivot)).toEqual(studioBefore);
      expect((await publicForm()).status).toBe(404);
    });

    it('lists in its erasure order every table holding an organization, but the two it keeps', async () => {
      const tables = await query<{ table_name: string }>(
        `select table_name from information_schema.columns
          where table_schema = 'public' and column_name = 'organization_id'`,
      );
      expect(tables.map((row) => row.table_name).sort()).toEqual(
        [...SqlOrganizationDataEraser.order, ...keptTables].sort(),
      );
    });

    it('drops every later event of the deleted organization, a member event included', async () => {
      await deliver(...deletionEvent('cancelled', atelierNord, 9));
      expect(
        await query(
          'select applied_sequence, intake_stopped from organization_deletions where organization_id = $1',
          [atelierNord],
        ),
      ).toEqual([{ applied_sequence: 6, intake_stopped: true }]);

      await deliver('project-member-joined', 'member.joined.v1', {
        id: randomUUID(),
        occurredAt: new Date().toISOString(),
        organizationId: atelierNord,
        actor: { type: 'user', id: stranger },
        version: 1,
        memberId: randomUUID(),
        userId: stranger,
        role: 'member',
        invitationId: null,
      });
      expect(
        await query('select id from organization_members where organization_id = $1', [
          atelierNord,
        ]),
      ).toEqual([]);
    });

    it('acknowledges a late notification authorization request without a job or a decision', async () => {
      await deliver(
        'decide-notification-delivery-authorization',
        'notification.delivery-authorization-requested.v1',
        {
          id: randomUUID(),
          occurredAt: new Date().toISOString(),
          organizationId: atelierNord,
          actor: { type: 'system', id: 'notification-service' },
          version: 1,
          authorizationRequestId: randomUUID(),
          recipientId: camille,
          subject: { kind: 'task-key', taskKey: 'CAD-1' },
          expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        },
      );

      expect(
        await query<{ count: number }>(
          `select count(*)::int as count from pgboss.job
            where name = 'task.decide-notification-delivery'
              and lower(data->>'organizationId') = $1`,
          [atelierNord],
        ),
      ).toEqual([{ count: 0 }]);
      expect(
        await query(
          'select authorization_request_id from notification_delivery_authorization_decisions where organization_id = $1',
          [atelierNord],
        ),
      ).toEqual([]);
    });

    it('acknowledges a late Storage verification of an intake attachment without a row', async () => {
      await deliver('verify-intake-attachment', 'intake.attachment-verified.v1', {
        id: randomUUID(),
        occurredAt: new Date().toISOString(),
        organizationId: atelierNord,
        actor: { type: 'system', id: 'storage-service' },
        version: 1,
        publicationId: randomUUID(),
        attachmentId: randomUUID(),
      });

      expect(
        await query(
          'select attachment_id from intake_attachment_reservations where organization_id = $1',
          [atelierNord],
        ),
      ).toEqual([]);
    });
  });

  describe('the erasure job', () => {
    it('resumes an interrupted erasure from what is left and changes nothing when run again', async () => {
      if (app === undefined) throw new Error('Application did not start');
      await seed(resumedOrganization, 'RES');
      await query(
        `insert into organization_deletions (organization_id, applied_sequence, intake_stopped, deleted_at)
         values ($1, 2, true, now())`,
        [resumedOrganization],
      );
      const eraser = new SqlOrganizationDataEraser(app.get(TenantTransactionRunner), []);
      const context = {
        organizationId: resumedOrganization,
        actor: { type: 'system' as const, id: null },
        role: null,
        scopes: [],
      };
      const first = await runWithOrganizationContext(context, () =>
        eraser.eraseBatch(resumedOrganization),
      );
      expect(first.outcome).toBe('erased');

      const erase = app.get(EraseOrganization);
      const resumed = await runWithOrganizationContext(context, () =>
        erase.execute({ organizationId: resumedOrganization }),
      );
      expect(resumed).toMatchObject({ outcome: 'erased' });
      const after = await rowsOf(resumedOrganization);
      for (const [table, count] of Object.entries(after)) {
        if (!keptTables.includes(table)) expect({ table, count }).toEqual({ table, count: 0 });
      }
      await expect(
        runWithOrganizationContext(context, () =>
          erase.execute({ organizationId: resumedOrganization }),
        ),
      ).resolves.toEqual({ outcome: 'erased', batches: 0, rows: 0 });
    });

    it('erases nothing of an organization without a tombstone', async () => {
      if (app === undefined) throw new Error('Application did not start');
      const before = await rowsOf(studioPivot);
      await expect(
        runWithOrganizationContext(
          {
            organizationId: studioPivot,
            actor: { type: 'system', id: null },
            role: null,
            scopes: [],
          },
          () =>
            app?.get(EraseOrganization).execute({ organizationId: studioPivot }) ??
            Promise.reject(new Error('No app')),
        ),
      ).resolves.toEqual({ outcome: 'not-deleted' });
      expect(await rowsOf(studioPivot)).toEqual(before);
    });
  });

  describe('the deletion lock against concurrent writes', () => {
    /**
     * Opens a transaction that plays a deletion transition still running: it holds the deletion
     * lock of the organization exclusively, as `ApplyOrganizationDeletionEvent` does, and writes
     * the state, uncommitted.
     */
    async function transition(org: string, state: string): Promise<pg.PoolClient> {
      if (db === undefined) throw new Error('Database did not start');
      const client = await db.connect();
      await client.query('begin');
      await client.query("select set_config('app.system_access', 'on', true)");
      await client.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [
        `organization-deletion:${org}`,
      ]);
      await client.query(
        `insert into organization_deletions (organization_id, applied_sequence, intake_stopped, deleted_at)
         values ($1, 1, true, ${state})
         on conflict (organization_id) do update
           set applied_sequence = 1, intake_stopped = true, deleted_at = ${state}`,
        [org],
      );
      return client;
    }

    /** Waits until a transaction waits for an advisory lock. */
    async function someoneWaits(): Promise<void> {
      await vi.waitFor(async () => {
        const [waiting] = await query<{ count: number }>(
          `select count(*)::int as count from pg_locks where locktype = 'advisory' and not granted`,
        );
        expect(waiting?.count).toBeGreaterThan(0);
      }, waitOptions);
    }

    it('refuses a submission that waited for a scheduling committing meanwhile', async () => {
      const raceList = await seed(intakeRaceOrganization, 'RAC');
      const published = await send('post', `/internal/v1/lists/${raceList}/intake-form/publish`, {
        org: intakeRaceOrganization,
      });
      expect(published.status, published.text).toBe(200);
      const form = GetIntakeFormConfigurationInternalResponse.parse(published.body as unknown);
      if (form.publicKey === null) throw new Error('Publication has no public key');
      const path = `/internal/v1/intake-forms/${form.publicKey}/submissions`;
      const body = { title: 'Accès SSO', contactEmail: 'prenom.nom@example.com' };
      const accepted = await send('post', path, { system: true, body });
      expect(accepted.status, accepted.text).toBe(200);
      const [before] = await query<{ count: number }>(
        'select count(*)::int as count from tasks where organization_id = $1',
        [intakeRaceOrganization],
      );

      const scheduling = await transition(intakeRaceOrganization, 'null');
      let committed = false;
      try {
        const pending = send('post', path, {
          system: true,
          body: { ...body, title: 'Accès SSO pendant la suppression' },
        });
        await someoneWaits();
        await scheduling.query('commit');
        committed = true;
        const refused = await pending;
        expect(refused.status, refused.text).toBe(404);
        expect(refused.body).toMatchObject({ code: 'intake-form.not-found' });
      } finally {
        if (!committed) await scheduling.query('rollback');
        scheduling.release();
      }
      expect(
        await query<{ count: number }>(
          'select count(*)::int as count from tasks where organization_id = $1',
          [intakeRaceOrganization],
        ),
      ).toEqual([before]);
    });

    it('drops a member event that waited for a final deletion committing meanwhile', async () => {
      const deletion = await transition(memberRaceOrganization, 'now()');
      let committed = false;
      try {
        const before = consumerInfo('project-member-joined').delivered.consumer_seq;
        compose(
          'exec',
          '-T',
          'nats-streams',
          'nats',
          'pub',
          '--jetstream',
          '--header',
          `Nats-Msg-Id:${randomUUID()}`,
          'evt.member.joined.v1',
          JSON.stringify({
            id: randomUUID(),
            occurredAt: new Date().toISOString(),
            organizationId: memberRaceOrganization,
            actor: { type: 'user', id: camille },
            version: 1,
            memberId: randomUUID(),
            userId: camille,
            role: 'owner',
            invitationId: null,
          }),
        );
        await someoneWaits();
        await deletion.query('commit');
        committed = true;
        await vi.waitFor(() => {
          const info = consumerInfo('project-member-joined');
          expect(info.delivered.consumer_seq).toBeGreaterThan(before);
          expect(info.ack_floor.consumer_seq).toBe(info.delivered.consumer_seq);
          expect(info.num_ack_pending).toBe(0);
        }, waitOptions);
      } finally {
        if (!committed) await deletion.query('rollback');
        deletion.release();
      }
      expect(
        await query('select id from organization_members where organization_id = $1', [
          memberRaceOrganization,
        ]),
      ).toEqual([]);
    });
  });

  describe('the recovery of missed deletions', () => {
    it('records the tombstones of the export, erases their data and resumes from the stored cursor', async () => {
      if (app === undefined) throw new Error('Application did not start');
      await seed(recoveredOrganization, 'REC');
      exportPages.set('', {
        items: [
          {
            organizationId: recoveredOrganization.toUpperCase(),
            deletedAt: '2026-11-20T03:00:00Z',
            ownerUserId: camille,
            organization: { name: 'Studio Pivot' },
          },
        ],
        nextCursor: 'after-first',
      });
      exportPages.set('after-first', { items: [], nextCursor: null });
      const recover = app.get(RecoverDeletedOrganizations);

      // A full scan: the tombstones, then the reconciliation of the stops left by earlier cases.
      await expect(recover.execute()).resolves.toMatchObject({
        outcome: 'recovered',
        recorded: 1,
        released: [],
        reconciliationUnavailable: false,
      });
      await erased(recoveredOrganization);
      expect(await query('select cursor from organization_deletion_recovery')).toEqual([
        { cursor: 'after-first' },
      ]);
      const after = await rowsOf(recoveredOrganization);
      for (const [table, count] of Object.entries(after)) {
        if (!keptTables.includes(table)) expect({ table, count }).toEqual({ table, count: 0 });
      }

      exportCalls.length = 0;
      await expect(recover.execute()).resolves.toMatchObject({
        outcome: 'recovered',
        pages: 1,
        recorded: 0,
        released: [],
      });
      expect(exportCalls.map((call) => call.cursor)).toEqual(['after-first']);
      const token = exportCalls[0]?.authorization?.replace(/^Bearer /u, '') ?? '';
      const claims = JSON.parse(
        Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8'),
      ) as { iss?: string; aud?: string };
      expect(claims).toMatchObject({ iss: 'task-service', aud: 'organization-service' });
    });

    /** Starts a new full scan and resets the fake organization-service reads. */
    async function resetScan(): Promise<void> {
      await query(`update organization_deletion_recovery set cursor = null, full_scan_started_at = null,
        last_full_scan_at = now() - interval '2 days', reconciliation_phase = null, reconciliation_cursor = null`);
      exportPages.clear();
      pendingPages.clear();
      pendingCalls.length = 0;
      lookupCalls.length = 0;
      lookupAnswers.clear();
      pendingFailureCursor = null;
      lookupStatus = 200;
    }

    /** Reads one persisted deletion state. */
    async function state(org: string) {
      const [row] = await query<{
        applied_sequence: number;
        intake_stopped: boolean;
        stop_delete_at: Date | null;
        deleted_at: Date | null;
        final_deletion_observed: boolean;
        final_sequence: number | null;
      }>(
        `select applied_sequence, intake_stopped, stop_delete_at, deleted_at, final_deletion_observed, final_sequence
         from organization_deletions where organization_id = $1`,
        [org],
      );
      if (row === undefined) throw new Error('Missing deletion state');
      return row;
    }

    it('resumes all pending pages before confirming unlisted stops', async () => {
      if (app === undefined) throw new Error('Application did not start');
      await resetScan();
      await deliver(...deletionEvent('scheduled', missedCancellationOrganization, 1));
      pendingPages.set('', {
        items: [
          {
            organizationId: recentlyDueOrganization,
            deletionSequence: 4,
            deletionId,
            deleteAt: '2027-01-01T10:00:00Z',
          },
        ],
        nextCursor: 'page-2',
      });
      pendingPages.set('page-2', { items: [], nextCursor: null });
      pendingFailureCursor = 'page-2';
      lookupAnswers.set(missedCancellationOrganization, {
        organizationId: missedCancellationOrganization,
        status: 'active',
        deletionSequence: 2,
        pendingDeletion: null,
      });
      const recover = app.get(RecoverDeletedOrganizations);
      await expect(recover.execute()).resolves.toMatchObject({ reconciliationUnavailable: true });
      expect(lookupCalls).toEqual([]);
      expect(await state(missedCancellationOrganization)).toMatchObject({
        intake_stopped: true,
        applied_sequence: 1,
      });
      expect(await state(recentlyDueOrganization)).toMatchObject({
        intake_stopped: true,
        applied_sequence: 4,
      });
      expect(
        await query(
          'select reconciliation_phase, reconciliation_cursor from organization_deletion_recovery',
        ),
      ).toEqual([{ reconciliation_phase: 'pending', reconciliation_cursor: 'page-2' }]);
      // The listed scheduling makes a late cancellation of an older deletion stale.
      await deliver(...deletionEvent('cancelled', recentlyDueOrganization, 3));
      expect(await state(recentlyDueOrganization)).toMatchObject({
        intake_stopped: true,
        applied_sequence: 4,
      });
      pendingFailureCursor = null;
      await expect(recover.execute()).resolves.toMatchObject({
        released: [missedCancellationOrganization],
        reconciliationUnavailable: false,
      });
      expect(pendingCalls).toEqual([null, 'page-2', 'page-2']);
      expect(lookupCalls.flat()).toContain(missedCancellationOrganization);
      expect(lookupCalls.flat()).not.toContain(recentlyDueOrganization);
      expect(await state(missedCancellationOrganization)).toMatchObject({
        intake_stopped: false,
        applied_sequence: 2,
        stop_delete_at: null,
      });
    });

    it('applies each authoritative lookup and leaves unknown and older answers stopped', async () => {
      if (app === undefined) throw new Error('Application did not start');
      await resetScan();
      const pendingNew = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e91';
      const pendingOld = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e92';
      const activeOld = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e93';
      const unknown = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e94';
      const fenced = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e95';
      for (const org of [
        staleDeadlineOrganization,
        pendingNew,
        pendingOld,
        activeOld,
        unknown,
        fenced,
      ]) {
        await deliver(...deletionEvent('scheduled', org, 3));
      }
      await query(
        'update organization_deletions set stop_delete_at = null, stop_sequence = null where organization_id = $1',
        [staleDeadlineOrganization],
      );
      lookupAnswers.set(staleDeadlineOrganization, {
        organizationId: staleDeadlineOrganization,
        status: 'active',
        deletionSequence: 3,
        pendingDeletion: null,
      });
      lookupAnswers.set(pendingNew, {
        organizationId: pendingNew,
        status: 'pending-deletion',
        deletionSequence: 5,
        pendingDeletion: { deletionId, deleteAt: '2027-01-01T10:00:00Z' },
      });
      lookupAnswers.set(pendingOld, {
        organizationId: pendingOld,
        status: 'pending-deletion',
        deletionSequence: 2,
        pendingDeletion: { deletionId, deleteAt: '2027-01-01T10:00:00Z' },
      });
      lookupAnswers.set(activeOld, {
        organizationId: activeOld,
        status: 'active',
        deletionSequence: 2,
        pendingDeletion: null,
      });
      lookupAnswers.set(fenced, {
        organizationId: fenced,
        status: 'deleted',
        deletionSequence: null,
        pendingDeletion: null,
      });
      await app.get(RecoverDeletedOrganizations).execute();
      expect(await state(staleDeadlineOrganization)).toMatchObject({
        intake_stopped: false,
        applied_sequence: 3,
      });
      expect(await state(pendingNew)).toMatchObject({
        intake_stopped: true,
        applied_sequence: 5,
        stop_delete_at: new Date('2027-01-01T10:00:00Z'),
      });
      expect(await state(pendingOld)).toMatchObject({ intake_stopped: true, applied_sequence: 3 });
      expect(await state(activeOld)).toMatchObject({ intake_stopped: true, applied_sequence: 3 });
      expect(await state(unknown)).toMatchObject({
        intake_stopped: true,
        applied_sequence: 3,
        final_deletion_observed: false,
      });
      expect(await state(fenced)).toMatchObject({
        intake_stopped: true,
        final_deletion_observed: true,
        final_sequence: null,
        deleted_at: null,
      });
      await deliver(...deletionEvent('cancelled', fenced, 20));
      expect(await state(fenced)).toMatchObject({
        intake_stopped: true,
        applied_sequence: 3,
        deleted_at: null,
      });
      await deliver(...deletionEvent('deleted', fenced, 4));
      await erased(fenced);
      const deleted = await state(fenced);
      expect(deleted).toMatchObject({
        intake_stopped: true,
        final_deletion_observed: true,
        final_sequence: 4,
      });
      expect(deleted.deleted_at).toBeInstanceOf(Date);
    });

    it('retains stops and retries when the lookup endpoint is unavailable', async () => {
      if (app === undefined) throw new Error('Application did not start');
      await resetScan();
      const unavailable = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e96';
      await deliver(
        ...deletionEvent('scheduled', unavailable, 1, new Date(Date.now() - 3 * dayMs)),
      );
      // 404: a release of organization-service that does not serve the lookup yet; 503: unavailable.
      for (const status of [404, 503]) {
        lookupStatus = status;
        await expect(app.get(RecoverDeletedOrganizations).execute()).resolves.toMatchObject({
          released: [],
          reconciliationUnavailable: true,
        });
        expect(await state(unavailable)).toMatchObject({
          intake_stopped: true,
          applied_sequence: 1,
          final_deletion_observed: false,
        });
        expect(
          await query(
            'select reconciliation_phase, reconciliation_cursor from organization_deletion_recovery',
          ),
        ).toEqual([{ reconciliation_phase: 'lookup', reconciliation_cursor: null }]);
      }
      lookupStatus = 200;
      lookupAnswers.set(unavailable, {
        organizationId: unavailable,
        status: 'active',
        deletionSequence: 2,
        pendingDeletion: null,
      });
      await app.get(RecoverDeletedOrganizations).execute();
      expect(await state(unavailable)).toMatchObject({
        intake_stopped: false,
        applied_sequence: 2,
      });
    });

    it('finishes a full scan begun more than a day ago from its checkpoint instead of restarting it', async () => {
      if (app === undefined) throw new Error('Application did not start');
      await resetScan();
      const longScan = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e98';
      await deliver(...deletionEvent('scheduled', longScan, 2));
      const [started] = await query<{ started: Date }>(
        `update organization_deletion_recovery
            set full_scan_started_at = now() - interval '3 days', reconciliation_phase = 'pending',
                reconciliation_cursor = 'resumed-page'
         returning full_scan_started_at as started`,
      );
      pendingPages.set('resumed-page', { items: [], nextCursor: null });
      lookupAnswers.set(longScan, {
        organizationId: longScan,
        status: 'active',
        deletionSequence: 3,
        pendingDeletion: null,
      });

      await expect(app.get(RecoverDeletedOrganizations).execute()).resolves.toMatchObject({
        released: [longScan],
        reconciliationUnavailable: false,
      });
      expect(pendingCalls).toEqual(['resumed-page']);
      expect(
        await query(
          `select full_scan_started_at, last_full_scan_at, reconciliation_phase
             from organization_deletion_recovery`,
        ),
      ).toEqual([
        {
          full_scan_started_at: null,
          last_full_scan_at: started?.started,
          reconciliation_phase: null,
        },
      ]);
    });

    it('loads what the previous release writes, and writes only rows that release loads', async () => {
      if (app === undefined) throw new Error('Application did not start');
      await resetScan();
      const previous = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e97';
      await deliver(...deletionEvent('scheduled', previous, 4));
      // The previous release cancels without clearing the deadline of the stop.
      await query(
        'update organization_deletions set applied_sequence = 5, intake_stopped = false where organization_id = $1',
        [previous],
      );
      // It only moves the cursor of the recovery row, during a reconciliation in progress too.
      await query(`update organization_deletion_recovery set cursor = 'previous-release',
        full_scan_started_at = now(), reconciliation_phase = 'lookup'`);

      await deliver(...deletionEvent('scheduled', previous, 6));
      expect(await state(previous)).toMatchObject({ applied_sequence: 6, intake_stopped: true });
      lookupAnswers.set(previous, {
        organizationId: previous,
        status: 'active',
        deletionSequence: 7,
        pendingDeletion: null,
      });
      await expect(app.get(RecoverDeletedOrganizations).execute()).resolves.toMatchObject({
        released: [previous],
      });
      expect(await state(previous)).toMatchObject({
        applied_sequence: 7,
        intake_stopped: false,
        stop_delete_at: null,
      });

      // Every row keeps the invariants the previous release checks when it loads a state.
      expect(
        await query(`select organization_id from organization_deletions
          where applied_sequence < 0 or (deleted_at is not null and not intake_stopped)
             or (erased_at is not null and deleted_at is null)`),
      ).toEqual([]);
    });
  });
});
