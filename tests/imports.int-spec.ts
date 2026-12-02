import { execFileSync } from 'node:child_process';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';

import {
  CreateImportInternalResponse,
  GetImportInternalResponse,
  ListImportsInternalResponse,
  ReserveImportUploadInternalResponse,
  StartImportInternalResponse,
} from '@cadenway/contracts/validators/internal/task-service';
import { createApplication, InternalTokenSigner, loadConfig } from '@cadenway/nest-common';
import type { Ed25519PublicJwk } from '@cadenway/nest-common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { AppModule } from '../src/app.module.js';
import { appConfigSchema } from '../src/config/app-config.js';
import { ReconcileImportsHandler } from '../src/modules/imports/presentation/jobs/handlers/imports/reconcile-imports.handler.js';
import {
  ADVERSARIAL_CSV,
  JIRA_EXPORT,
  PRODUIT_BOARD,
} from '../src/modules/imports/domain/policies/parsing/import-sources.fixture.js';
import { mirrorCurrentMembership } from './support/current-membership.fixture.js';

const project = `imports-test-${String(process.pid)}`;
const organizationId = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e10';
const otherOrganization = '01938f6e-0000-7000-8000-000000000002';
const camille = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e11';
const ines = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e12';
const hugo = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e13';
const lea = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e14';
const composeFile = resolve(process.cwd(), 'compose.dev.yaml');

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

/**
 * A fake of the import sources of storage-service: files by reservation, reads that can be held
 * until a test releases them, and the calls it received with the claims of their tokens.
 */
class FakeStorage {
  // #region Properties
  /** The uploaded files by reservation. */
  public readonly files = new Map<string, Buffer>();

  /** Reads held until released, by reservation. */
  public readonly gates = new Map<string, Promise<void>>();

  /** The calls received: method, reservation and the claims of the token. */
  public readonly calls: { method: string; uploadId: string; claims: Record<string, unknown> }[] =
    [];

  /** The HTTP server. */
  public readonly server: Server = createServer((incoming, outgoing) => {
    void this.answer(incoming, outgoing);
  });
  // #endregion

  // #region Methods
  /** Answers one call. */
  private async answer(incoming: IncomingMessage, outgoing: ServerResponse): Promise<void> {
    const match = /^\/internal\/v1\/import-sources\/([^/]+)(\/content)?$/u.exec(incoming.url ?? '');
    const token = (incoming.headers.authorization ?? '').replace(/^Bearer /u, '');
    const claims = JSON.parse(
      Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8') || '{}',
    ) as Record<string, unknown>;
    const uploadId = match?.[1] ?? '';
    this.calls.push({ method: incoming.method ?? '', uploadId, claims });
    if (incoming.method === 'DELETE' && match?.[2] === undefined) {
      this.files.delete(uploadId);
      outgoing.writeHead(204).end();
      return;
    }
    await this.gates.get(uploadId);
    const file = this.files.get(uploadId);
    if (incoming.method !== 'GET' || match?.[2] === undefined || file === undefined) {
      outgoing.writeHead(409, { 'content-type': 'application/problem+json' }).end(
        JSON.stringify({
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          code: 'import-source.upload-not-ready',
        }),
      );
      return;
    }
    outgoing.writeHead(200, { 'content-type': 'application/octet-stream' }).end(file);
  }
  // #endregion
}

describe('imports with PostgreSQL, NATS and a fake storage-service', () => {
  let app: NestExpressApplication | undefined;
  let db: pg.Pool | undefined;
  let signer: InternalTokenSigner;
  const storage = new FakeStorage();
  let spaceId = '';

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
    method: 'get' | 'post' | 'patch',
    path: string,
    options: { body?: object; headers?: Record<string, string>; actor?: string; org?: string } = {},
  ): Promise<request.Response> {
    if (app === undefined) throw new Error('Application did not start');
    const token = await signer.sign('task-service', {
      actor: { type: 'user', id: options.actor ?? camille },
      organizationId: options.org ?? organizationId,
    });
    let call = request(app.getHttpServer())[method](path).set('Authorization', `Bearer ${token}`);
    for (const [name, value] of Object.entries(options.headers ?? {})) call = call.set(name, value);
    if (options.body !== undefined) call = call.send(options.body);
    return call;
  }

  /** Reserves an upload and stores the file in the fake Storage. */
  async function upload(
    source: 'trello' | 'jira' | 'csv',
    text: string,
    actor: string = camille,
  ): Promise<string> {
    const json = source === 'trello';
    const response = await send('post', '/internal/v1/import-uploads', {
      actor,
      body: {
        source,
        fileName: json ? 'produit.json' : 'export-projets.csv',
        contentType: json ? 'application/json' : 'text/csv',
        sizeBytes: Buffer.byteLength(text),
      },
    });
    expect(response.status, response.text).toBe(201);
    const reservation = ReserveImportUploadInternalResponse.parse(response.body as unknown);
    expect(response.headers.location).toBe(`/internal/v1/import-uploads/${reservation.uploadId}`);
    storage.files.set(reservation.uploadId, Buffer.from(text));
    return reservation.uploadId;
  }

  /** Creates an import of the file into "Produit". */
  async function create(uploadId: string, actor: string = camille): Promise<string> {
    const response = await send('post', '/internal/v1/imports', {
      actor,
      body: { uploadId, spaceId, timeZone: 'Europe/Paris' },
    });
    expect(response.status, response.text).toBe(201);
    return CreateImportInternalResponse.parse(response.body as unknown).id;
  }

  /** Waits until the import reaches one of the states, and returns it. */
  async function until(importId: string, statuses: readonly string[], actor: string = camille) {
    return vi.waitFor(
      async () => {
        const response = await send('get', `/internal/v1/imports/${importId}`, { actor });
        expect(response.status, response.text).toBe(200);
        const found = GetImportInternalResponse.parse(response.body as unknown);
        expect(statuses).toContain(found.status);
        return found;
      },
      { timeout: 45_000, interval: 250 },
    );
  }

  /** Waits until the last import of Camille is terminal, so another one can start. */
  async function settleActive(): Promise<void> {
    await vi.waitFor(
      async () => {
        const rows = await query<{ count: number }>(
          `select count(*)::int as count from imports where organization_id = $1 and created_by = $2
           and status in ('analyzing', 'ready', 'queued', 'running')`,
          [organizationId, camille],
        );
        expect(rows).toEqual([{ count: 0 }]);
      },
      { timeout: 45_000, interval: 250 },
    );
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
    for (const [userId, role] of [
      [camille, 'owner'],
      [ines, 'member'],
      [hugo, 'guest'],
      [lea, 'member'],
    ]) {
      await query(
        'insert into organization_members (organization_id,id,user_id,role,version) values ($1,$2,$3,$4,1)',
        [organizationId, randomUUID(), userId, role],
      );
    }
    await query(
      'insert into organization_members (organization_id,id,user_id,role,version) values ($1,$2,$3,$4,1)',
      [otherOrganization, randomUUID(), camille, 'owner'],
    );
    await new Promise<void>((done) => storage.server.listen(0, '127.0.0.1', done));
    const storagePort = (storage.server.address() as AddressInfo).port;
    const gateway = generateKeyPairSync('ed25519').privateKey.export({ format: 'jwk' });
    const task = generateKeyPairSync('ed25519').privateKey.export({ format: 'jwk' });
    if (gateway.x === undefined || gateway.d === undefined) throw new Error('Missing key material');
    const publicJwk: Ed25519PublicJwk = {
      kty: 'OKP',
      crv: 'Ed25519',
      x: gateway.x,
      kid: 'imports-test',
    };
    vi.stubEnv('PORT', '3013');
    vi.stubEnv('LOG_PRETTY', 'false');
    vi.stubEnv('DATABASE_URL', `postgres://task_app:task_app@127.0.0.1:${postgresPort}/task`);
    vi.stubEnv('NATS_URL', `nats://127.0.0.1:${natsPort}`);
    vi.stubEnv('NATS_USER', 'task');
    vi.stubEnv('NATS_PASSWORD', 'task');
    vi.stubEnv('INTERNAL_TOKEN_AUDIENCE', 'task-service');
    vi.stubEnv('INTERNAL_TOKEN_TRUSTED_ISSUERS', JSON.stringify({ 'api-gateway': [publicJwk] }));
    vi.stubEnv('TASK_IMPORTS_ENABLED', 'true');
    vi.stubEnv('STORAGE_SERVICE_URL', `http://127.0.0.1:${String(storagePort)}`);
    vi.stubEnv('ORGANIZATION_SERVICE_URL', 'http://127.0.0.1:9');
    vi.stubEnv(
      'TASK_SERVICE_INTERNAL_TOKEN_PRIVATE_JWK',
      JSON.stringify({ ...task, kid: 'task-imports' }),
    );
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
    mirrorCurrentMembership(app);
    signer = await InternalTokenSigner.create({
      issuer: 'api-gateway',
      privateJwk: { ...publicJwk, d: gateway.d },
    });
    const space = await send('post', '/internal/v1/spaces', {
      body: { name: 'Produit', prefix: 'PRO', icon: 'rocket', color: 'violet' },
    });
    expect(space.status, space.text).toBe(201);
    spaceId = (space.body as { space: { id: string } }).space.id;
  }, 300_000);

  afterAll(async () => {
    try {
      await app?.close();
      await db?.end();
      await new Promise<void>((done) =>
        storage.server.close(() => {
          done();
        }),
      );
    } finally {
      vi.unstubAllEnvs();
      compose('down', '--volumes', '--remove-orphans');
    }
  }, 120_000);

  it('imports a Trello board in one transaction with its facts, report and file deletion', async () => {
    const uploadId = await upload('trello', JSON.stringify(PRODUIT_BOARD));
    const importId = await create(uploadId);
    const ready = await until(importId, ['ready']);
    expect(ready.analysis).toMatchObject({
      taskCount: 3,
      skippedCount: 3,
      commentCount: 2,
      checklistItemCount: 3,
      statuses: [
        { value: 'En cours', taskCount: 2, suggestedStatus: 'progress' },
        { value: 'À faire', taskCount: 1, suggestedStatus: 'todo' },
      ],
    });
    const read = storage.calls.find((call) => call.method === 'GET' && call.uploadId === uploadId);
    expect(read?.claims).toMatchObject({
      iss: 'task-service',
      aud: 'storage-service',
      actor: { type: 'system', id: 'task-service' },
      organization_id: organizationId,
    });

    const started = await send('post', `/internal/v1/imports/${importId}/start`, {
      headers: { 'If-Match': `"${String(ready.version)}"` },
      body: {
        memberMapping: [
          { value: 'camillemartin', userId: camille },
          { value: 'inesroux', userId: ines },
        ],
      },
    });
    expect(started.status, started.text).toBe(202);
    expect(StartImportInternalResponse.parse(started.body as unknown).status).toBe('queued');
    const done = await until(importId, ['completed']);
    expect(done.result).toMatchObject({
      tasksCreated: 3,
      subtasksCreated: 0,
      commentsCreated: 2,
      checklistItemsCreated: 3,
      skippedCount: 3,
      adjustedCount: 1,
    });
    const listId = done.result?.lists[0]?.listId;
    expect(done.result?.lists[0]?.name).toBe('Produit');

    const tasks = await query<{ key: string; name: string; status: string; created_by_id: string }>(
      `select key_prefix || '-' || key_number as key, name, status, created_by_id from tasks
       where organization_id = $1 and list_id = $2 order by key_number`,
      [organizationId, listId],
    );
    expect(tasks.map((task) => [task.key, task.name, task.status, task.created_by_id])).toEqual([
      ['PRO-1', 'Préparer la démo', 'todo', camille],
      ['PRO-2', 'Refondre l’écran de connexion SSO', 'progress', camille],
      ['PRO-3', 'Écrire la doc SSO', 'progress', camille],
    ]);
    expect(
      await query(
        `select text, done from checklist_items c join tasks t on t.organization_id = c.organization_id
         and t.id = c.task_id where t.organization_id = $1 and t.key_number = 2 and t.key_prefix = 'PRO'
         order by c.position`,
        [organizationId],
      ),
    ).toEqual([
      { text: 'Maquette', done: true },
      { text: 'Bouton Google', done: true },
      { text: 'Recette', done: false },
    ]);
    const comments = await query<{ body: string; actor_id: string }>(
      `select body, actor_id from task_comments where organization_id = $1 order by created_at, id`,
      [organizationId],
    );
    expect(comments).toEqual([
      { body: '**Inès Roux**, 2026-11-10:\n\nMaquette @camillemartin validée', actor_id: camille },
      { body: '**Camille Martin**, 2026-11-11:\n\nJe reprends demain', actor_id: camille },
    ]);
    expect(
      await query(
        `select kind, count(*)::int as count from activity_entries
         where organization_id = $1 and list_id = $2 group by 1 order by 1`,
        [organizationId, listId],
      ),
    ).toEqual([
      { kind: 'comment', count: 2 },
      { kind: 'create', count: 3 },
    ]);
    const events = await query<{ event_name: string; count: number; with_import: number }>(
      `select event_name, count(*)::int as count,
       count(*) filter (where payload->>'importId' = $2)::int as with_import
       from outbox_events where organization_id = $1 and (payload->>'listId' = $3)
       group by event_name order by event_name`,
      [organizationId, importId, listId],
    );
    expect(events).toEqual([
      { event_name: 'list.created.v1', count: 1, with_import: 1 },
      { event_name: 'task.created.v1', count: 3, with_import: 3 },
    ]);

    const report = await send('get', `/internal/v1/imports/${importId}/report`);
    expect(report.status, report.text).toBe(200);
    expect(report.headers['content-disposition']).toBe(
      `attachment; filename="import-${importId}.csv"`,
    );
    expect(report.text).toBe(
      '\uFEFFsourceRef;line;outcome;code;taskKey\n"Todo0001";;created;;PRO-1\n"Blank001";;skipped;name-missing;\n"Abc12345";;created;;PRO-2\n"KdP0qL2x";;adjusted;attachment-dropped;PRO-3\n"Zx81mN0a";;skipped;archived;\n"Old00001";;skipped;archived;\n',
    );
    await vi.waitFor(
      () => {
        expect(
          storage.calls.some((call) => call.method === 'DELETE' && call.uploadId === uploadId),
        ).toBe(true);
      },
      { timeout: 30_000, interval: 250 },
    );
  });

  it('rechecks members and statuses in the write transaction', async () => {
    const uploadId = await upload('jira', JIRA_EXPORT);
    const importId = await create(uploadId);
    const ready = await until(importId, ['ready']);
    let release = (): void => undefined;
    storage.gates.set(uploadId, new Promise<void>((done) => (release = done)));
    const started = await send('post', `/internal/v1/imports/${importId}/start`, {
      body: {
        statusMapping: [{ value: 'Backlog', status: 'backlog' }],
        memberMapping: [
          { value: '712020:cm', userId: camille },
          { value: '712020:ir', userId: ines },
        ],
      },
    });
    expect(started.status, started.text).toBe(202);
    expect(ready.analysis?.subtaskCount).toBe(1);
    await until(importId, ['running']);
    await query(
      `update organization_members set role = 'guest', version = version + 1 where organization_id = $1 and user_id = $2`,
      [organizationId, ines],
    );
    const hidden = await send('patch', `/internal/v1/spaces/${spaceId}`, {
      body: { statuses: { backlog: { hidden: true } } },
    });
    expect(hidden.status, hidden.text).toBe(200);
    release();
    const done = await until(importId, ['completed']);
    expect(done.result).toMatchObject({ tasksCreated: 3, subtasksCreated: 1 });
    const report = await send('get', `/internal/v1/imports/${importId}/report`);
    expect(report.text).toContain('"CAD-490";4;adjusted;member-no-longer-eligible;');
    expect(report.text).toContain('"MKT-7";6;adjusted;status-hidden;');
    const marketing = await query<{ status: string; labels: string[] }>(
      `select t.status, array(select name from task_labels l where l.organization_id = t.organization_id
       and l.task_id = t.id order by l.position) as labels from tasks t
       where t.organization_id = $1 and t.name = 'Campagne de lancement'`,
      [organizationId],
    );
    expect(marketing).toEqual([{ status: 'todo', labels: ['Backlog'] }]);
    const assigned = await query(
      `select count(*)::int as count from outbox_events where organization_id = $1
       and event_name in ('task.assigned.v1', 'comment.created.v1')`,
      [organizationId],
    );
    expect(assigned).toEqual([{ count: 0 }]);
    await query(
      `update organization_members set role = 'member', version = version + 1 where organization_id = $1 and user_id = $2`,
      [organizationId, ines],
    );
    expect(
      (
        await send('patch', `/internal/v1/spaces/${spaceId}`, {
          body: { statuses: { backlog: { hidden: false } } },
        })
      ).status,
    ).toBe(200);
  });

  it('cancels a run before its write, writing nothing and deleting the file', async () => {
    const uploadId = await upload('csv', ADVERSARIAL_CSV);
    const importId = await create(uploadId);
    await until(importId, ['ready']);
    let release = (): void => undefined;
    storage.gates.set(uploadId, new Promise<void>((done) => (release = done)));
    expect(
      (await send('post', `/internal/v1/imports/${importId}/start`, { body: {} })).status,
    ).toBe(202);
    await until(importId, ['running']);
    const cancelled = await send('post', `/internal/v1/imports/${importId}/cancel`, { body: {} });
    expect(cancelled.status, cancelled.text).toBe(200);
    release();
    await new Promise((done) => setTimeout(done, 2_000));
    expect((await until(importId, ['cancelled'])).result).toBeNull();
    expect(
      await query(
        `select count(*)::int as count from tasks where organization_id = $1 and name = 'Boucle A'`,
        [organizationId],
      ),
    ).toEqual([{ count: 0 }]);
    const again = await send('post', `/internal/v1/imports/${importId}/cancel`, { body: {} });
    expect(again.status).toBe(200);
    await vi.waitFor(
      () => {
        expect(
          storage.calls.some((call) => call.method === 'DELETE' && call.uploadId === uploadId),
        ).toBe(true);
      },
      { timeout: 30_000, interval: 250 },
    );
  });

  it('encodes adversarial source references in the report and re-analyzes columns', async () => {
    const uploadId = await upload('csv', ADVERSARIAL_CSV);
    const importId = await create(uploadId);
    const ready = await until(importId, ['ready']);
    const same = await send('post', `/internal/v1/imports/${importId}/columns`, {
      body: {
        columnMapping: (ready.analysis?.columns ?? []).flatMap((column) =>
          column.field === null ? [] : [{ index: column.index, field: column.field }],
        ),
      },
    });
    expect(same.status, same.text).toBe(202);
    expect(GetImportInternalResponse.parse(same.body as unknown).version).toBe(ready.version);
    const invalid = await send('post', `/internal/v1/imports/${importId}/columns`, {
      body: { columnMapping: [{ index: 1, field: 'comment' }] },
    });
    expect(invalid.status).toBe(422);
    expect(invalid.body).toMatchObject({ code: 'import.mapping-invalid' });
    expect(
      (await send('post', `/internal/v1/imports/${importId}/start`, { body: {} })).status,
    ).toBe(202);
    await until(importId, ['completed']);
    const report = await send('get', `/internal/v1/imports/${importId}/report`);
    expect(report.text.split('\n').slice(1, 3)).toEqual([
      '"\'=HYPERLINK(""https://example.com"",""clic"")";2;adjusted;member-unmatched;PRO-8',
      '"\'+33 6 12 34 56 78";3;adjusted;status-unmatched;PRO-9',
    ]);
    expect(report.text).toContain('"\'=1+1";7;skipped;duplicate-source-id;');
    expect(report.text).toContain("\"'=cmd|' /C calc'!A0\";8;created;;");
    expect(report.text).toContain('"CAD-12;xy";9;skipped;name-missing;');
  });

  it('refuses what the contract refuses', async () => {
    await settleActive();
    const guest = await send('post', '/internal/v1/import-uploads', {
      actor: hugo,
      body: { source: 'csv', fileName: 'a.csv', contentType: 'text/csv', sizeBytes: 10 },
    });
    expect(guest.status).toBe(403);
    expect(guest.body).toMatchObject({ code: 'organization.role-forbidden' });
    const large = await send('post', '/internal/v1/import-uploads', {
      actor: lea,
      body: { source: 'csv', fileName: 'a.csv', contentType: 'text/csv', sizeBytes: 20_971_521 },
    });
    expect(large.status).toBe(422);
    expect(large.body).toMatchObject({ code: 'import.file-too-large' });
    for (let index = 0; index < 5; index += 1) await upload('csv', 'name\nA', lea);
    const sixth = await send('post', '/internal/v1/import-uploads', {
      actor: lea,
      body: { source: 'csv', fileName: 'a.csv', contentType: 'text/csv', sizeBytes: 10 },
    });
    expect(sixth.status).toBe(409);
    expect(sixth.body).toMatchObject({ code: 'import.upload-limit-reached' });

    const missing = await send('post', '/internal/v1/import-uploads', {
      body: { source: 'csv', fileName: 'vide.csv', contentType: 'text/csv', sizeBytes: 10 },
    });
    const missingId = ReserveImportUploadInternalResponse.parse(missing.body as unknown).uploadId;
    let release = (): void => undefined;
    storage.gates.set(missingId, new Promise<void>((done) => (release = done)));
    const unknownZone = await send('post', '/internal/v1/imports', {
      body: { uploadId: missingId, spaceId, timeZone: 'Mars/Olympus' },
    });
    expect(unknownZone.status).toBe(400);
    const importId = await create(missingId);
    const second = await send('post', '/internal/v1/imports', {
      body: { uploadId: await upload('csv', 'name\nA'), spaceId, timeZone: 'Europe/Paris' },
    });
    expect(second.status).toBe(409);
    expect(second.body).toMatchObject({ code: 'import.already-active', details: { importId } });
    release();
    const failed = await until(importId, ['failed']);
    expect(failed.failure).toEqual({ code: 'file-missing' });
    expect((await send('get', `/internal/v1/imports/${importId}/report`)).body).toMatchObject({
      code: 'import.report-unavailable',
      details: { status: 'failed' },
    });
    expect((await send('get', `/internal/v1/imports/${importId}`, { actor: ines })).status).toBe(
      404,
    );
    expect(
      (await send('get', `/internal/v1/imports/${importId}`, { org: otherOrganization })).status,
    ).toBe(404);
    const used = await send('post', '/internal/v1/imports', {
      body: { uploadId: missingId, spaceId, timeZone: 'Europe/Paris' },
    });
    expect(used.status).toBe(409);
    expect(used.body).toMatchObject({ code: 'import.upload-used' });

    const page = await send('get', '/internal/v1/imports?limit=2');
    expect(page.status, page.text).toBe(200);
    const first = ListImportsInternalResponse.parse(page.body as unknown);
    expect(first.items[0]?.id).toBe(importId);
    expect(first.nextCursor).not.toBeNull();
    const next = await send('get', `/internal/v1/imports?limit=2&cursor=${first.nextCursor ?? ''}`);
    expect(next.status).toBe(200);
    expect(
      (await send('get', `/internal/v1/imports?cursor=${first.nextCursor ?? ''}`, { actor: ines }))
        .status,
    ).toBe(400);
  });

  it('refuses a mapping to a guest and a stale If-Match at start', async () => {
    const uploadId = await upload('trello', JSON.stringify(PRODUIT_BOARD));
    const importId = await create(uploadId);
    const ready = await until(importId, ['ready']);
    const guest = await send('post', `/internal/v1/imports/${importId}/start`, {
      body: { memberMapping: [{ value: 'camillemartin', userId: hugo }] },
    });
    expect(guest.status).toBe(422);
    expect(guest.body).toMatchObject({
      code: 'import.member-invalid',
      details: { userIds: [hugo] },
    });
    const stale = await send('post', `/internal/v1/imports/${importId}/start`, {
      headers: { 'If-Match': `"${String(ready.version + 5)}"` },
      body: {},
    });
    expect(stale.status).toBe(412);
    const cancelled = await send('post', `/internal/v1/imports/${importId}/cancel`, { body: {} });
    expect(cancelled.status).toBe(200);
    expect(
      (await send('post', `/internal/v1/imports/${importId}/start`, { body: {} })).body,
    ).toMatchObject({
      code: 'import.ended',
      details: { status: 'cancelled' },
    });
  });

  it('settles an import stuck past its deadline in a system transaction, file deletion included', async () => {
    await settleActive();
    const uploadId = await upload('csv', 'name\nA');
    let release = (): void => undefined;
    storage.gates.set(uploadId, new Promise<void>((done) => (release = done)));
    const importId = await create(uploadId);
    await query(
      `update imports set phase_deadline = now() - interval '1 minute' where organization_id = $1 and id = $2`,
      [organizationId, importId],
    );
    if (app === undefined) throw new Error('Application did not start');
    await app.get(ReconcileImportsHandler).handle({
      id: randomUUID(),
      queue: 'task.reconcile-imports',
      payload: null,
      organizationId: null,
      attempt: 1,
      signal: new AbortController().signal,
    });
    const rows = await query<{ status: string; failure: string | null }>(
      'select status, failure from imports where organization_id = $1 and id = $2',
      [organizationId, importId],
    );
    expect(rows).toEqual([{ status: 'failed', failure: 'timed-out' }]);
    release();
    await vi.waitFor(
      () => {
        expect(
          storage.calls.some((call) => call.method === 'DELETE' && call.uploadId === uploadId),
        ).toBe(true);
      },
      { timeout: 30_000, interval: 250 },
    );
    expect((await until(importId, ['failed'])).failure).toEqual({ code: 'timed-out' });
  });
});
