import { execFileSync, spawnSync } from 'node:child_process';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import type {
  MemberJoinedV1,
  MemberRemovedV1,
  MemberRoleChangedV1,
  OrganizationOwnershipTransferredV1,
} from '@cadenway/contracts/events/organization-service';
import { createApplication, loadConfig, runWithOrganizationContext } from '@cadenway/nest-common';
import type { Ed25519PublicJwk, OrganizationContext } from '@cadenway/nest-common';
import { TenantTransactionRunner } from '@cadenway/nest-common/database';
import type { TransactionClient } from '@cadenway/nest-common/database';
import type { NestExpressApplication } from '@nestjs/platform-express';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { AppModule } from '../src/app.module.js';
import { ApplyMembershipChange } from '../src/modules/organization-members/application/use-cases/commands/membership/apply-membership-change/apply-membership-change.use-case.js';
import { FindOrganizationMember } from '../src/modules/organization-members/application/use-cases/queries/membership/find-organization-member/find-organization-member.use-case.js';
import { FindOrganizationOwner } from '../src/modules/organization-members/application/use-cases/queries/membership/find-organization-owner/find-organization-owner.use-case.js';
import { appConfigSchema } from '../src/config/app-config.js';
import { DEFAULT_SPACE_STATUSES } from '../src/modules/spaces/domain/value-objects/status/space-statuses.value-object.js';
import { HandOverAwaitingSpaces } from '../src/modules/spaces/public/space/hand-over-awaiting-spaces.js';

// The copy of the memberships of organization-service, on a disposable PostgreSQL and NATS: the
// service as main.ts assembles it (the `task_app` role, the `task` NATS user), started from
// compose.dev.yaml as a throwaway Compose project on free ports, as service-wiring.int-spec.ts
// does. Member events are published to `EVENTS` with the `admin` user of the `nats-streams`
// container, as the outbox relay of organization-service would publish them, and the copy is read
// through the use cases another module would call, inside the tenant transaction of its context.
// The rows are read as the migrator role, which sets the system access of the policy, since row-level
// security is forced on its own table.

/** Compose file of the development dependencies. */
const composeFile: string = fileURLToPath(new URL('../compose.dev.yaml', import.meta.url));

/** Throwaway project name, distinct from the other specs and from any developer stack. */
const project = `cadenway-task-service-members-test-${String(process.pid)}`;

/** Role of a membership, as the contract names it. */
type MemberRole = MemberJoinedV1['role'];

/** How long the copy may take to follow a published event. */
const waitOptions = { timeout: 15_000, interval: 200 } as const;

/** Atelier Nord, the organization of the mockup. */
const atelierNordId = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e10';

/**
 * Another organization, which must never see a membership of Atelier Nord, nor be seen from it. Its
 * members reuse the account and the membership id of Camille Martin, which only the key
 * `(organization_id, id)` keeps apart.
 */
const otherOrganizationId = '01938f6e-0000-7000-8000-000000000002';

/**
 * Camille Martin (CM), owner of Atelier Nord, who joined before the service started. Her account
 * and her membership id.
 */
const camilleMartin = {
  userId: '01938f6e-8a42-7d5b-b2c9-5e1f3a6d9c24',
  memberId: '01938f6e-9000-7000-8000-0000000000c1',
} as const;

/** Inès Robert (IR), who joins Atelier Nord after the start, is promoted, then removed. */
const inesRobert = {
  userId: '01938f6e-8a42-7d5b-b2c9-5e1f3a6d9c25',
  memberId: '01938f6e-9000-7000-8000-0000000000c2',
} as const;

/** Hugo Dubois (HD), whose events arrive out of order. */
const hugoDubois = {
  userId: '01938f6e-8a42-7d5b-b2c9-5e1f3a6d9c26',
  memberId: '01938f6e-9000-7000-8000-0000000000c3',
} as const;

/** Léa Petit (LP), whose join is delivered twice. */
const leaPetit = {
  userId: '01938f6e-8a42-7d5b-b2c9-5e1f3a6d9c27',
  memberId: '01938f6e-9000-7000-8000-0000000000c4',
} as const;

/** Membership id of Hugo Dubois, owner of the other organization. */
const hugoOtherMemberId = '01938f6e-9000-7000-8000-0000000000c5';

/**
 * Léa Petit in the other organization, whose join is published with upper-case ids: the copy keeps
 * them lower-case.
 */
const leaOtherMemberId = '01938f6e-9000-7000-8000-0000000000ca';

/** A membership of Léa Petit whose first insert races a role change. */
const leaRacingMemberId = '01938f6e-9000-7000-8000-0000000000cb';

/** A second, `guest` membership of Hugo Dubois: the one a re-join would create. */
const hugoGuestMemberId = '01938f6e-9000-7000-8000-0000000000cc';

/** The `guest` membership Inès Robert gets when she joins again after her removal. */
const inesGuestMemberId = '01938f6e-9000-7000-8000-0000000000cd';

/** The `admin` membership she gets after that, whose removal is still to arrive. */
const inesAdminMemberId = '01938f6e-9000-7000-8000-0000000000ce';

/**
 * An organization whose ownership moves from Camille Martin to Inès Robert, kept apart from Atelier
 * Nord so that its owner stays Camille Martin for the other specs.
 */
const transferOrganizationId = '01938f6e-0000-7000-8000-000000000003';

/**
 * The memberships of the transfer organization. Inès Robert's id sorts before Camille Martin's, so
 * the transfer applies her change first: the refused transfer below has a change to roll back.
 */
const transferMembers = {
  ines: { userId: inesRobert.userId, memberId: '01938f6e-9000-7000-8000-0000000000d1' },
  camille: { userId: camilleMartin.userId, memberId: '01938f6e-9000-7000-8000-0000000000d2' },
} as const;

/** An organization whose previous owner is removed before the transfer reaches the copy. */
const removedOwnerOrganizationId = '01938f6e-0000-7000-8000-000000000004';

/** Hugo Dubois, its owner who leaves after the transfer, and Léa Petit, who takes it over. */
const removedOwnerMembers = {
  hugo: { userId: hugoDubois.userId, memberId: '01938f6e-9000-7000-8000-0000000000d3' },
  lea: { userId: leaPetit.userId, memberId: '01938f6e-9000-7000-8000-0000000000d4' },
} as const;

/** An organization whose transfer reaches the copy before the joins of its two members. */
const unseenOrganizationId = '01938f6e-0000-7000-8000-000000000005';

/** Camille Martin, its previous owner, and Inès Robert, its new owner. */
const unseenMembers = {
  camille: { userId: camilleMartin.userId, memberId: '01938f6e-9000-7000-8000-0000000000d5' },
  ines: { userId: inesRobert.userId, memberId: '01938f6e-9000-7000-8000-0000000000d6' },
} as const;

/**
 * Organizations of the owner handover after a transfer: one whose events spell the organization in
 * upper case, one whose two transfers arrive in reverse order, one whose handover meets a lock,
 * and one whose owner joins with an upper-case organization.
 */
const handoverOrganizations = {
  upperCaseTransfer: '01938f6e-0000-7000-8000-000000000006',
  reversedTransfers: '01938f6e-0000-7000-8000-000000000007',
  lockedHandover: '01938f6e-0000-7000-8000-000000000008',
  upperCaseJoin: '01938f6e-0000-7000-8000-000000000009',
  batchFirst: '01938f6e-0000-7000-8000-00000000000a',
  transferFirst: '01938f6e-0000-7000-8000-00000000000b',
  cleanUpTrigger: '01938f6e-0000-7000-8000-00000000000c',
} as const;

/** The memberships of the handover organizations, one per account and organization. */
const handoverMembers = {
  camille: (organization: string) => ({
    userId: camilleMartin.userId,
    memberId: `01938f6e-9100-7000-8000-${organization.slice(-4)}000000c1`,
  }),
  ines: (organization: string) => ({
    userId: inesRobert.userId,
    memberId: `01938f6e-9100-7000-8000-${organization.slice(-4)}000000c2`,
  }),
  hugo: (organization: string) => ({
    userId: hugoDubois.userId,
    memberId: `01938f6e-9100-7000-8000-${organization.slice(-4)}000000c3`,
  }),
} as const;

/** The account of a member who left while the owner was unknown: their private space awaits one. */
const formerMemberUserId = '01938f6e-8a42-7d5b-b2c9-5e1f3a6d9c2f';

/** The four durable consumers, by handler, with the event each filters. */
const consumers = [
  { handler: 'project-member-joined', event: 'member.joined.v1' },
  { handler: 'project-member-role-changed', event: 'member.role-changed.v1' },
  { handler: 'project-member-removed', event: 'member.removed.v1' },
  { handler: 'project-ownership-transferred', event: 'organization.ownership-transferred.v1' },
] as const;

/** The consumer of the transfers of ownership. */
const transferHandler = 'project-ownership-transferred';

/** A membership of a transfer, at its version after the transfer. */
interface TransferMembership {
  readonly person: { readonly userId: string; readonly memberId: string };
  readonly membershipVersion: number;
}

/** An `organization.ownership-transferred.v1` as organization-service emits it. */
interface OwnershipTransfer {
  readonly organizationId: string;
  readonly newOwner: TransferMembership;
  readonly previousOwner: TransferMembership;
}

/** Which member event. */
type MemberEventKind = 'joined' | 'role-changed' | 'removed';

/** A member event as organization-service emits it. */
interface MemberEvent {
  readonly kind: MemberEventKind;
  readonly organizationId: string;
  readonly person: { readonly userId: string; readonly memberId: string };
  readonly role: MemberRole;
  readonly version: number;
  /** For a role change: the role before it, `member` when omitted. */
  readonly previousRole?: MemberRole;
}

/** A member event after its publication: the same body can be published again. */
interface PublishedEvent {
  readonly id: string;
  readonly kind: MemberEventKind;
  readonly body: string;
}

/** What the durable consumer reports to the `admin` user (`nats consumer info --json`). */
interface ConsumerInfo {
  readonly config: {
    readonly max_deliver: number;
    readonly deliver_policy: string;
    readonly filter_subject: string;
  };
  readonly delivered: { readonly consumer_seq: number };
  readonly ack_floor: { readonly consumer_seq: number };
  readonly num_ack_pending: number;
  readonly num_redelivered: number;
  readonly num_pending: number;
}

/** A row of `organization_members`, as the specs read it. */
interface MemberRow {
  readonly user_id: string;
  readonly role: MemberRole;
  readonly version: number;
  readonly removed_at: Date | null;
  readonly updated_at: Date;
}

/**
 * Runs `docker compose` on the throwaway project.
 *
 * @param args - Compose command and its arguments.
 * @returns The standard output.
 */
function compose(...args: readonly string[]): string {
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
 * Runs the NATS command line of the `nats-streams` container against the broker of the project.
 *
 * @param env - Variables that replace the `admin` credentials of the container for this call.
 * @param args - Arguments of the `nats` command.
 * @returns Whether the broker accepted the command.
 */
function brokerAccepts(env: Readonly<Record<string, string>>, ...args: readonly string[]): boolean {
  const variables = Object.entries(env).flatMap(([name, value]) => ['--env', `${name}=${value}`]);
  try {
    compose('exec', '-T', ...variables, 'nats-streams', 'nats', '--timeout', '2s', ...args);
    return true;
  } catch {
    return false;
  }
}

/**
 * Runs the NATS command line like `brokerAccepts` and returns everything it wrote, whatever its exit
 * code: `nats request` exits 0 when the broker refuses the publication, and says so only in its
 * output.
 *
 * @param env - Variables that replace the `admin` credentials of the container for this call.
 * @param args - Arguments of the `nats` command.
 * @returns The standard output followed by the standard error.
 */
function brokerOutput(env: Readonly<Record<string, string>>, ...args: readonly string[]): string {
  const variables = Object.entries(env).flatMap(([name, value]) => ['--env', `${name}=${value}`]);
  const result = spawnSync(
    'docker',
    [
      'compose',
      '--project-name',
      project,
      '--file',
      composeFile,
      'exec',
      '-T',
      ...variables,
      'nats-streams',
      'nats',
      '--timeout',
      '2s',
      ...args,
    ],
    { encoding: 'utf8', env: { ...process.env, DEV_POSTGRES_PORT: '0', DEV_NATS_PORT: '0' } },
  );
  return `${result.stdout}${result.stderr}`;
}

/** The credentials of the `task` user, with the inbox prefix its grants require. */
const task = { NATS_USER: 'task', NATS_PASSWORD: 'task' } as const;

/**
 * Reads the published host port of a service of the project.
 *
 * @param service - Compose service.
 * @param port - Port inside the container.
 * @returns The host port.
 */
function hostPort(service: string, port: string): string {
  return compose('port', service, port).trim().split(':').at(-1) ?? '';
}

/**
 * Reads a durable consumer of `EVENTS` as the `admin` user.
 *
 * @param handler - The handler of the consumer, after `task-service__`.
 * @returns What the broker reports.
 */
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

/**
 * Builds a member event as organization-service emits it, with a new event id.
 *
 * @param event - The event.
 * @returns Its id and its JSON body.
 */
function toPublishedEvent(event: MemberEvent): PublishedEvent {
  const id = randomUUID();
  const common = {
    id,
    occurredAt: new Date().toISOString(),
    organizationId: event.organizationId,
    version: event.version,
    memberId: event.person.memberId,
    userId: event.person.userId,
    role: event.role,
  };
  let payload: MemberJoinedV1 | MemberRoleChangedV1 | MemberRemovedV1;
  switch (event.kind) {
    case 'joined':
      // The actor of a join is the account that joined; no invitation for these members.
      payload = { ...common, actor: { type: 'user', id: event.person.userId }, invitationId: null };
      break;
    case 'role-changed':
      // Changed by Camille Martin, the owner. The module never reads `previousRole`.
      payload = {
        ...common,
        actor: { type: 'user', id: camilleMartin.userId },
        previousRole: event.previousRole ?? 'member',
      };
      break;
    case 'removed':
      payload = { ...common, actor: { type: 'user', id: camilleMartin.userId } };
      break;
  }
  return { id, kind: event.kind, body: JSON.stringify(payload) };
}

/**
 * Publishes a member event on its `evt.` subject with the `admin` user, waiting for the
 * acknowledgement of the stream.
 *
 * @param published - The event.
 * @param messageId - The `Nats-Msg-Id`: the broker drops a second message with the same one within
 * its duplicate window, so a redelivery of the same event takes another.
 */
function publish(published: PublishedEvent, messageId: string): void {
  compose(
    'exec',
    '-T',
    'nats-streams',
    'nats',
    'pub',
    '--jetstream',
    '--header',
    `Nats-Msg-Id:${messageId}`,
    `evt.member.${published.kind}.v1`,
    published.body,
  );
}

/**
 * Publishes a member event and waits until its consumer has delivered it and acknowledged
 * everything it delivered, so that the copy holds the outcome of the event, applied or ignored.
 *
 * @param published - The event, new or already published.
 * @param messageId - The `Nats-Msg-Id`.
 */
async function deliver(published: PublishedEvent, messageId: string): Promise<void> {
  const handler = `project-member-${published.kind}`;
  const before = consumerInfo(handler).delivered.consumer_seq;
  publish(published, messageId);
  await vi.waitFor(() => {
    const info = consumerInfo(handler);
    expect(info.delivered.consumer_seq).toBeGreaterThan(before);
    expect(info.ack_floor.consumer_seq).toBe(info.delivered.consumer_seq);
    expect(info.num_ack_pending).toBe(0);
    expect(info.num_pending).toBe(0);
  }, waitOptions);
}

/**
 * Publishes a new member event and waits for its outcome.
 *
 * @param event - The event.
 * @returns The published event, to publish again.
 */
async function emit(event: MemberEvent): Promise<PublishedEvent> {
  const published = toPublishedEvent(event);
  await deliver(published, published.id);
  return published;
}

/**
 * Builds an `organization.ownership-transferred.v1` as organization-service emits it, with a new
 * event id. The new owner becomes `owner` from `admin`, the previous owner `admin`.
 *
 * @param transfer - The transfer.
 * @returns Its id and its JSON body.
 */
function toPublishedTransfer(transfer: OwnershipTransfer): {
  readonly id: string;
  readonly body: string;
} {
  const id = randomUUID();
  const payload: OrganizationOwnershipTransferredV1 = {
    id,
    occurredAt: new Date().toISOString(),
    organizationId: transfer.organizationId,
    actor: { type: 'user', id: transfer.newOwner.person.userId },
    version: 4,
    transferId: randomUUID(),
    newOwner: {
      ...transfer.newOwner.person,
      role: 'owner',
      previousRole: 'admin',
      membershipVersion: transfer.newOwner.membershipVersion,
    },
    previousOwner: {
      ...transfer.previousOwner.person,
      role: 'admin',
      previousRole: 'owner',
      membershipVersion: transfer.previousOwner.membershipVersion,
    },
  };
  return { id, body: JSON.stringify(payload) };
}

/**
 * Publishes a transfer on its `evt.` subject with the `admin` user.
 *
 * @param published - The transfer.
 * @param messageId - The `Nats-Msg-Id`.
 */
function publishTransfer(
  published: { readonly id: string; readonly body: string },
  messageId: string,
): void {
  compose(
    'exec',
    '-T',
    'nats-streams',
    'nats',
    'pub',
    '--jetstream',
    '--header',
    `Nats-Msg-Id:${messageId}`,
    'evt.organization.ownership-transferred.v1',
    published.body,
  );
}

/**
 * Publishes a transfer and waits until its consumer has delivered and acknowledged it, as
 * `deliver` does for a member event.
 *
 * @param published - The transfer, new or already published.
 * @param messageId - The `Nats-Msg-Id`.
 */
async function deliverTransfer(
  published: { readonly id: string; readonly body: string },
  messageId: string,
): Promise<void> {
  const before = consumerInfo(transferHandler).delivered.consumer_seq;
  publishTransfer(published, messageId);
  await vi.waitFor(() => {
    const info = consumerInfo(transferHandler);
    expect(info.delivered.consumer_seq).toBeGreaterThan(before);
    expect(info.ack_floor.consumer_seq).toBe(info.delivered.consumer_seq);
    expect(info.num_ack_pending).toBe(0);
    expect(info.num_pending).toBe(0);
  }, waitOptions);
}

/**
 * Publishes a new transfer and waits for its outcome.
 *
 * @param transfer - The transfer.
 * @returns The published transfer, to publish again.
 */
async function emitTransfer(
  transfer: OwnershipTransfer,
): Promise<{ readonly id: string; readonly body: string }> {
  const published = toPublishedTransfer(transfer);
  await deliverTransfer(published, published.id);
  return published;
}

/**
 * Creates the public key of a trusted issuer: the configuration requires one, and no request is
 * sent in this spec.
 *
 * @returns The public key for the verifier.
 */
function trustedIssuerKey(): Ed25519PublicJwk {
  const { x } = generateKeyPairSync('ed25519').privateKey.export({ format: 'jwk' });
  if (x === undefined) {
    throw new Error('Node returned an Ed25519 JWK without its key material.');
  }
  return { kty: 'OKP', crv: 'Ed25519', x, kid: 'test-api-gateway' };
}

/**
 * The organization context of the actor of a request, as the internal token gives it.
 *
 * @param organizationId - Organization of the context.
 * @returns The context the tenant runner reads.
 */
function contextOf(organizationId: string): OrganizationContext {
  return {
    organizationId,
    actor: { type: 'user', id: camilleMartin.userId },
    role: null,
    scopes: [],
  };
}

describe('organization members copy', () => {
  let app: NestExpressApplication | undefined;
  let migrator: pg.Pool;

  /**
   * The running application.
   *
   * @returns The application created in `beforeAll`.
   */
  function service(): NestExpressApplication {
    if (app === undefined) {
      throw new Error('The application did not start.');
    }
    return app;
  }

  /**
   * Runs work in the tenant transaction of an organization, as the module of a request would.
   *
   * @param organizationId - Organization of the context.
   * @param work - Work that receives the transaction.
   * @returns What the work returns.
   */
  async function inTenant<T>(
    organizationId: string,
    work: (client: TransactionClient) => Promise<T>,
  ): Promise<T> {
    const tenant = service().get(TenantTransactionRunner);
    return runWithOrganizationContext(contextOf(organizationId), () =>
      tenant.run((tx) => work(tx.client)),
    );
  }

  /**
   * Reads the current membership of an account, through `FindOrganizationMember`.
   *
   * @param organizationId - Organization of the context, which the query also names.
   * @param userId - The account.
   * @returns The membership, or `null`.
   */
  async function findMember(
    organizationId: string,
    userId: string,
  ): Promise<{ readonly memberId: string; readonly role: MemberRole } | null> {
    const query = service().get(FindOrganizationMember);
    return inTenant(organizationId, () => query.execute({ organizationId, userId }));
  }

  /**
   * Reads the owner of an organization, through `FindOrganizationOwner`.
   *
   * @param organizationId - Organization of the context, which the query also names.
   * @returns The owner, or `null`.
   */
  async function findOwner(
    organizationId: string,
  ): Promise<{ readonly memberId: string; readonly userId: string } | null> {
    const query = service().get(FindOrganizationOwner);
    return inTenant(organizationId, () => query.execute({ organizationId }));
  }

  /**
   * Reads a stored membership as the migrator role. Row-level security is forced on the table, so
   * the transaction sets the system access of the policy, as the system runner of the application
   * does.
   *
   * @param organizationId - Organization of the row.
   * @param memberId - Id of the membership.
   * @returns The row, or `null`.
   */
  async function storedMember(organizationId: string, memberId: string): Promise<MemberRow | null> {
    const client = await migrator.connect();
    try {
      await client.query('begin');
      await client.query(`select set_config('app.system_access', 'on', true)`);
      const result = await client.query<MemberRow>(
        `select user_id, role, version::int as version, removed_at, updated_at
           from organization_members where organization_id = $1 and id = $2`,
        [organizationId, memberId],
      );
      await client.query('commit');
      return result.rows[0] ?? null;
    } catch (error) {
      await client.query('rollback');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Counts the lock requests of the database that wait for another transaction. Read from
   * `pg_locks`, which the migrator role sees for every session, unlike the wait events of
   * `pg_stat_activity`, which a role sees only for its own.
   *
   * @returns The number of lock requests not granted yet.
   */
  async function waitingLocks(): Promise<number> {
    const result = await migrator.query<{ waiting: number }>(
      'select count(*)::int as waiting from pg_locks where not granted',
    );
    return result.rows[0]?.waiting ?? 0;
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
    const postgresPort = hostPort('postgres', '5432');
    const natsPort = hostPort('nats', '4222');

    vi.stubEnv(
      'MIGRATION_DATABASE_URL',
      `postgres://task_migrator:task_migrator@127.0.0.1:${postgresPort}/task`,
    );
    vi.resetModules();
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      await import('../src/migrate.js');
    } finally {
      log.mockRestore();
    }
    migrator = new pg.Pool({
      connectionString: `postgres://task_migrator:task_migrator@127.0.0.1:${postgresPort}/task`,
      max: 2,
    });

    // The consumers do not exist yet: what is published now is history the service must still read.
    for (const { handler } of consumers) {
      expect(
        brokerAccepts({}, 'consumer', 'info', 'EVENTS', `task-service__${handler}`),
        `the consumer ${handler} existed before the service started`,
      ).toBe(false);
    }
    const owner = toPublishedEvent({
      kind: 'joined',
      organizationId: atelierNordId,
      person: camilleMartin,
      role: 'owner',
      version: 1,
    });
    publish(owner, owner.id);

    vi.stubEnv('PORT', '3013');
    vi.stubEnv('LOG_PRETTY', 'false');
    vi.stubEnv('DATABASE_URL', `postgres://task_app:task_app@127.0.0.1:${postgresPort}/task`);
    vi.stubEnv('NATS_URL', `nats://127.0.0.1:${natsPort}`);
    vi.stubEnv('NATS_USER', 'task');
    vi.stubEnv('NATS_PASSWORD', 'task');
    vi.stubEnv('INTERNAL_TOKEN_AUDIENCE', 'task-service');
    vi.stubEnv(
      'INTERNAL_TOKEN_TRUSTED_ISSUERS',
      JSON.stringify({ 'api-gateway': [trustedIssuerKey()] }),
    );

    // As main.ts: the configuration is read inside the start-up, never when a module is imported.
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
  });

  afterAll(async () => {
    try {
      await app?.close();
      await migrator.end();
    } finally {
      vi.unstubAllEnvs();
      compose('down', '--volumes', '--remove-orphans');
    }
  });

  describe('history the stream holds before the consumers exist (deliverPolicy all)', () => {
    it('copies the owner who joined before the service started, with the role of the event', async () => {
      await vi.waitFor(async () => {
        expect(await findMember(atelierNordId, camilleMartin.userId)).toEqual({
          memberId: camilleMartin.memberId,
          role: 'owner',
        });
      }, waitOptions);

      expect(await findOwner(atelierNordId)).toEqual({
        memberId: camilleMartin.memberId,
        userId: camilleMartin.userId,
      });
    });

    it('keeps one durable consumer per member event, each with 32 deliveries and the whole history', () => {
      for (const { handler, event } of consumers) {
        const { config } = consumerInfo(handler);

        expect(config).toMatchObject({
          max_deliver: 32,
          deliver_policy: 'all',
          filter_subject: `evt.${event}`,
        });
      }
    });
  });

  describe('the life of a membership: join, role change, removal', () => {
    it('copies a member who joins after the start, with the role of the event', async () => {
      await emit({
        kind: 'joined',
        organizationId: atelierNordId,
        person: inesRobert,
        role: 'member',
        version: 1,
      });

      expect(await findMember(atelierNordId, inesRobert.userId)).toEqual({
        memberId: inesRobert.memberId,
        role: 'member',
      });
    });

    it('takes the role of a role change of a higher version', async () => {
      await emit({
        kind: 'role-changed',
        organizationId: atelierNordId,
        person: inesRobert,
        role: 'admin',
        version: 2,
      });

      expect(await findMember(atelierNordId, inesRobert.userId)).toEqual({
        memberId: inesRobert.memberId,
        role: 'admin',
      });
      expect(await storedMember(atelierNordId, inesRobert.memberId)).toMatchObject({
        role: 'admin',
        version: 2,
        removed_at: null,
      });
    });

    it('answers as for a non-member after a removal, and keeps the row marked removed', async () => {
      await emit({
        kind: 'removed',
        organizationId: atelierNordId,
        person: inesRobert,
        role: 'admin',
        version: 3,
      });

      expect(await findMember(atelierNordId, inesRobert.userId)).toBeNull();
      const row = await storedMember(atelierNordId, inesRobert.memberId);
      expect(row).toMatchObject({ role: 'admin', version: 3 });
      expect(row?.removed_at).toBeInstanceOf(Date);
    });

    it('does not bring a removed member back when a late join of a lower version arrives', async () => {
      await emit({
        kind: 'joined',
        organizationId: atelierNordId,
        person: inesRobert,
        role: 'member',
        version: 1,
      });

      expect(await findMember(atelierNordId, inesRobert.userId)).toBeNull();
      const row = await storedMember(atelierNordId, inesRobert.memberId);
      expect(row).toMatchObject({ role: 'admin', version: 3 });
      expect(row?.removed_at).toBeInstanceOf(Date);
    });
  });

  describe('events that arrive out of order', () => {
    it('keeps the role of the highest version when an older role change arrives late', async () => {
      await emit({
        kind: 'joined',
        organizationId: atelierNordId,
        person: hugoDubois,
        role: 'member',
        version: 1,
      });
      await emit({
        kind: 'role-changed',
        organizationId: atelierNordId,
        person: hugoDubois,
        role: 'admin',
        version: 3,
      });
      expect(await findMember(atelierNordId, hugoDubois.userId)).toMatchObject({ role: 'admin' });

      await emit({
        kind: 'role-changed',
        organizationId: atelierNordId,
        person: hugoDubois,
        role: 'guest',
        version: 2,
      });

      expect(await findMember(atelierNordId, hugoDubois.userId)).toEqual({
        memberId: hugoDubois.memberId,
        role: 'admin',
      });
      expect(await storedMember(atelierNordId, hugoDubois.memberId)).toMatchObject({
        role: 'admin',
        version: 3,
        removed_at: null,
      });
    });
  });

  describe('redelivery of an event', () => {
    it('applies an event once when it is delivered again with the same event id', async () => {
      const joined = await emit({
        kind: 'joined',
        organizationId: atelierNordId,
        person: leaPetit,
        role: 'member',
        version: 1,
      });
      const before = await storedMember(atelierNordId, leaPetit.memberId);
      expect(before).toMatchObject({ role: 'member', version: 1, removed_at: null });

      // Another broker message id, or the duplicate window of the stream would drop the second one.
      await deliver(joined, `${joined.id}-again`);

      const processed = await migrator.query<{ rows: number }>(
        `select count(*)::int as rows from processed_events
          where consumer = 'task-service__project-member-joined' and event_id = $1`,
        [joined.id],
      );
      expect(processed.rows).toEqual([{ rows: 1 }]);
      expect(await storedMember(atelierNordId, leaPetit.memberId)).toEqual(before);
      expect(await findMember(atelierNordId, leaPetit.userId)).toEqual({
        memberId: leaPetit.memberId,
        role: 'member',
      });
    });
  });

  describe('isolation between organizations under row-level security', () => {
    it('shows each organization its own members and owner only, though the other holds the same account and membership id', async () => {
      await emit({
        kind: 'joined',
        organizationId: otherOrganizationId,
        person: { userId: hugoDubois.userId, memberId: hugoOtherMemberId },
        role: 'owner',
        version: 1,
      });
      await emit({
        kind: 'joined',
        organizationId: otherOrganizationId,
        person: camilleMartin,
        role: 'guest',
        version: 1,
      });

      expect(await findOwner(atelierNordId)).toEqual({
        memberId: camilleMartin.memberId,
        userId: camilleMartin.userId,
      });
      expect(await findOwner(otherOrganizationId)).toEqual({
        memberId: hugoOtherMemberId,
        userId: hugoDubois.userId,
      });
      expect(await findMember(atelierNordId, camilleMartin.userId)).toEqual({
        memberId: camilleMartin.memberId,
        role: 'owner',
      });
      expect(await findMember(otherOrganizationId, camilleMartin.userId)).toEqual({
        memberId: camilleMartin.memberId,
        role: 'guest',
      });
      expect(await findMember(atelierNordId, hugoDubois.userId)).toMatchObject({ role: 'admin' });
      expect(await findMember(otherOrganizationId, hugoDubois.userId)).toMatchObject({
        role: 'owner',
      });
    });

    it('answers a query that names another organization as for a non-member', async () => {
      const members = service().get(FindOrganizationMember);
      const owners = service().get(FindOrganizationOwner);

      const member = await inTenant(atelierNordId, () =>
        members.execute({ organizationId: otherOrganizationId, userId: camilleMartin.userId }),
      );
      const owner = await inTenant(atelierNordId, () =>
        owners.execute({ organizationId: otherOrganizationId }),
      );

      expect(member).toBeNull();
      expect(owner).toBeNull();
    });

    it('returns only the rows of its organization to a direct select of the tenant transaction', async () => {
      const read = (organizationId: string): Promise<readonly string[]> =>
        inTenant(organizationId, async (client) => {
          const result = await client.query('select organization_id from organization_members');
          const rows = result.rows as readonly { readonly organization_id: string }[];
          return rows.map((row) => row.organization_id);
        });

      const atelierNord = await read(atelierNordId);
      const other = await read(otherOrganizationId);

      expect(atelierNord.length).toBeGreaterThanOrEqual(4);
      expect(new Set(atelierNord)).toEqual(new Set([atelierNordId]));
      expect(other).toEqual([otherOrganizationId, otherOrganizationId]);
    });

    it('refuses with 42501 a row for another organization written from a tenant transaction', async () => {
      await expect(
        inTenant(atelierNordId, (client) =>
          client.query(
            `insert into organization_members (organization_id, id, user_id, role, version)
             values ($1, $2, $3, 'member', 1)`,
            [otherOrganizationId, randomUUID(), leaPetit.userId],
          ),
        ),
      ).rejects.toMatchObject({ code: '42501' });
    });
  });

  describe('a removal that names another account than the copy', () => {
    it('still ends the membership and keeps the stored account', async () => {
      await emit({
        kind: 'removed',
        organizationId: atelierNordId,
        person: { userId: hugoDubois.userId, memberId: leaPetit.memberId },
        role: 'member',
        version: 2,
      });

      expect(await findMember(atelierNordId, leaPetit.userId)).toBeNull();
      const row = await storedMember(atelierNordId, leaPetit.memberId);
      expect(row).toMatchObject({ user_id: leaPetit.userId, version: 2 });
      expect(row?.removed_at).toBeInstanceOf(Date);
      expect(await findMember(atelierNordId, hugoDubois.userId)).toMatchObject({ role: 'admin' });
    });
  });

  describe('ids that arrive in upper case', () => {
    it('stores them in lower case, so that a later lower-case event finds the same membership', async () => {
      await emit({
        kind: 'joined',
        organizationId: otherOrganizationId.toUpperCase(),
        person: {
          userId: leaPetit.userId.toUpperCase(),
          memberId: leaOtherMemberId.toUpperCase(),
        },
        role: 'member',
        version: 1,
      });

      expect(await storedMember(otherOrganizationId, leaOtherMemberId)).toMatchObject({
        user_id: leaPetit.userId,
        role: 'member',
        version: 1,
      });

      await emit({
        kind: 'role-changed',
        organizationId: otherOrganizationId,
        person: { userId: leaPetit.userId, memberId: leaOtherMemberId },
        role: 'admin',
        version: 2,
      });

      expect(await findMember(otherOrganizationId, leaPetit.userId)).toEqual({
        memberId: leaOtherMemberId,
        role: 'admin',
      });
    });
  });

  describe('two active memberships of one account', () => {
    it('answers the least privileged role when the guest membership arrives after the admin one', async () => {
      expect(await findMember(atelierNordId, hugoDubois.userId)).toMatchObject({ role: 'admin' });

      await emit({
        kind: 'joined',
        organizationId: atelierNordId,
        person: { userId: hugoDubois.userId, memberId: hugoGuestMemberId },
        role: 'guest',
        version: 1,
      });

      expect(await findMember(atelierNordId, hugoDubois.userId)).toEqual({
        memberId: hugoGuestMemberId,
        role: 'guest',
      });
    });

    it('answers the least privileged role when the admin membership arrives after the guest one', async () => {
      await emit({
        kind: 'joined',
        organizationId: atelierNordId,
        person: { userId: inesRobert.userId, memberId: inesGuestMemberId },
        role: 'guest',
        version: 1,
      });
      await emit({
        kind: 'joined',
        organizationId: atelierNordId,
        person: { userId: inesRobert.userId, memberId: inesAdminMemberId },
        role: 'admin',
        version: 1,
      });

      expect(await findMember(atelierNordId, inesRobert.userId)).toEqual({
        memberId: inesGuestMemberId,
        role: 'guest',
      });
    });
  });

  describe('the first insert of a membership that two events handle at once', () => {
    it('waits for the transaction that inserted it, then applies the higher version on the stored row', async () => {
      const tenant = service().get(TenantTransactionRunner);
      const apply = service().get(ApplyMembershipChange);
      let inserted: () => void = () => undefined;
      const insertedFirst = new Promise<void>((resolve) => {
        inserted = resolve;
      });
      let release: () => void = () => undefined;
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      let applied = false;

      // The first transaction inserts the membership at version 1 and keeps it uncommitted.
      const first = runWithOrganizationContext(contextOf(atelierNordId), () =>
        tenant.run(async (tx) => {
          await tx.client.query(
            `insert into organization_members (organization_id, id, user_id, role, version)
             values ($1, $2, $3, 'member', 1)`,
            [atelierNordId, leaRacingMemberId, leaPetit.userId],
          );
          inserted();
          await released;
        }),
      );
      try {
        await insertedFirst;
        // The second does not see the row, so its insert waits on the key of the first.
        const second = runWithOrganizationContext(contextOf(atelierNordId), () =>
          apply.execute({
            kind: 'role-changed',
            organizationId: atelierNordId,
            memberId: leaRacingMemberId,
            userId: leaPetit.userId,
            role: 'admin',
            version: 2,
            occurredAt: new Date(),
          }),
        ).then(() => {
          applied = true;
        });

        await vi.waitFor(async () => {
          expect(await waitingLocks()).toBeGreaterThanOrEqual(1);
        }, waitOptions);
        expect(applied).toBe(false);
        expect(await storedMember(atelierNordId, leaRacingMemberId)).toBeNull();

        release();
        await Promise.all([first, second]);
      } finally {
        release();
        await first;
      }

      expect(applied).toBe(true);
      expect(await storedMember(atelierNordId, leaRacingMemberId)).toMatchObject({
        role: 'admin',
        version: 2,
        removed_at: null,
      });
    });
  });

  describe('a transfer of ownership (organization.ownership-transferred.v1)', () => {
    /**
     * Counts the processed ids of a transfer.
     *
     * @param eventId - The event id.
     * @returns How many times the deduplicator recorded it.
     */
    async function processedTransfers(eventId: string): Promise<number> {
      const result = await migrator.query<{ rows: number }>(
        `select count(*)::int as rows from processed_events
          where consumer = 'task-service__project-ownership-transferred' and event_id = $1`,
        [eventId],
      );
      return result.rows[0]?.rows ?? 0;
    }

    let applied: { readonly id: string; readonly body: string } | undefined;

    it('applies both role changes once: the new owner becomes owner and the previous one admin', async () => {
      const { camille, ines } = transferMembers;
      await emit({
        kind: 'joined',
        organizationId: transferOrganizationId,
        person: camille,
        role: 'owner',
        version: 1,
      });
      await emit({
        kind: 'joined',
        organizationId: transferOrganizationId,
        person: ines,
        role: 'member',
        version: 1,
      });
      await emit({
        kind: 'role-changed',
        organizationId: transferOrganizationId,
        person: ines,
        role: 'admin',
        version: 2,
      });

      applied = await emitTransfer({
        organizationId: transferOrganizationId,
        newOwner: { person: ines, membershipVersion: 3 },
        previousOwner: { person: camille, membershipVersion: 2 },
      });

      expect(await findOwner(transferOrganizationId)).toEqual(ines);
      expect(await findMember(transferOrganizationId, camille.userId)).toEqual({
        memberId: camille.memberId,
        role: 'admin',
      });
      expect(await storedMember(transferOrganizationId, ines.memberId)).toMatchObject({
        role: 'owner',
        version: 3,
        removed_at: null,
      });
      expect(await storedMember(transferOrganizationId, camille.memberId)).toMatchObject({
        role: 'admin',
        version: 2,
        removed_at: null,
      });
      expect(await processedTransfers(applied.id)).toBe(1);
    });

    it('changes nothing when the same transfer is delivered again with the same event id', async () => {
      const { camille, ines } = transferMembers;
      if (applied === undefined) {
        throw new Error('The transfer of the previous test was not published.');
      }
      const before = [
        await storedMember(transferOrganizationId, ines.memberId),
        await storedMember(transferOrganizationId, camille.memberId),
      ];

      // Another broker message id, or the duplicate window of the stream would drop the second one.
      await deliverTransfer(applied, `${applied.id}-again`);

      expect(await processedTransfers(applied.id)).toBe(1);
      expect([
        await storedMember(transferOrganizationId, ines.memberId),
        await storedMember(transferOrganizationId, camille.memberId),
      ]).toEqual(before);
    });

    it('skips a transfer whose membership versions the copy already holds', async () => {
      const { camille, ines } = transferMembers;
      const before = [
        await storedMember(transferOrganizationId, ines.memberId),
        await storedMember(transferOrganizationId, camille.memberId),
      ];

      // A late, older transfer back to Camille Martin, at the versions the copy already holds.
      const stale = await emitTransfer({
        organizationId: transferOrganizationId,
        newOwner: { person: camille, membershipVersion: 2 },
        previousOwner: { person: ines, membershipVersion: 3 },
      });

      expect(await processedTransfers(stale.id)).toBe(1);
      expect(await findOwner(transferOrganizationId)).toEqual(ines);
      expect([
        await storedMember(transferOrganizationId, ines.memberId),
        await storedMember(transferOrganizationId, camille.memberId),
      ]).toEqual(before);
    });

    it('keeps a previous owner removed when the removal arrives before the transfer', async () => {
      const { hugo, lea } = removedOwnerMembers;
      await emit({
        kind: 'joined',
        organizationId: removedOwnerOrganizationId,
        person: hugo,
        role: 'owner',
        version: 1,
      });
      await emit({
        kind: 'joined',
        organizationId: removedOwnerOrganizationId,
        person: lea,
        role: 'member',
        version: 1,
      });
      // Removed as an admin after the transfer, at version 3; the transfer gave him version 2.
      await emit({
        kind: 'removed',
        organizationId: removedOwnerOrganizationId,
        person: hugo,
        role: 'admin',
        version: 3,
      });

      await emitTransfer({
        organizationId: removedOwnerOrganizationId,
        newOwner: { person: lea, membershipVersion: 2 },
        previousOwner: { person: hugo, membershipVersion: 2 },
      });

      expect(await findMember(removedOwnerOrganizationId, hugo.userId)).toBeNull();
      const row = await storedMember(removedOwnerOrganizationId, hugo.memberId);
      expect(row).toMatchObject({ role: 'admin', version: 3 });
      expect(row?.removed_at).toBeInstanceOf(Date);
      expect(await findOwner(removedOwnerOrganizationId)).toEqual(lea);
    });

    it('creates both memberships with the roles of the transfer when the copy has not seen them, and a late join does not undo it', async () => {
      const { camille, ines } = unseenMembers;

      await emitTransfer({
        organizationId: unseenOrganizationId,
        newOwner: { person: ines, membershipVersion: 3 },
        previousOwner: { person: camille, membershipVersion: 2 },
      });

      expect(await storedMember(unseenOrganizationId, ines.memberId)).toMatchObject({
        user_id: ines.userId,
        role: 'owner',
        version: 3,
        removed_at: null,
      });
      expect(await storedMember(unseenOrganizationId, camille.memberId)).toMatchObject({
        user_id: camille.userId,
        role: 'admin',
        version: 2,
        removed_at: null,
      });

      await emit({
        kind: 'joined',
        organizationId: unseenOrganizationId,
        person: camille,
        role: 'owner',
        version: 1,
      });

      expect(await findOwner(unseenOrganizationId)).toEqual(ines);
      expect(await findMember(unseenOrganizationId, camille.userId)).toEqual({
        memberId: camille.memberId,
        role: 'admin',
      });
    });
  });

  describe('the owner handover job after the copy learns an owner', () => {
    /** The state of a job of the queue, as pg-boss stores it. */
    type JobState = 'created' | 'retry' | 'active' | 'completed' | 'cancelled' | 'failed';

    /**
     * Inserts, as the migrator role, a private space of a member who left while the owner of the
     * organization was unknown: it awaits an owner.
     *
     * @param organizationId - Organization of the space.
     * @returns The id of the space.
     */
    async function seedAwaitingSpace(organizationId: string): Promise<string> {
      const client = await migrator.connect();
      try {
        await client.query('begin');
        await client.query(`select set_config('app.system_access', 'on', true)`);
        const result = await client.query<{ id: string }>(
          `insert into spaces (organization_id, name, prefix, color, visibility, owner_user_id, statuses, awaiting_owner)
           values ($1, 'Carnet', 'CRN', 'violet', 'private', $2, $3, true)
           returning id::text as id`,
          [organizationId, formerMemberUserId, JSON.stringify(DEFAULT_SPACE_STATUSES)],
        );
        await client.query('commit');
        const id = result.rows[0]?.id;
        if (id === undefined) {
          throw new Error('The space was not inserted.');
        }
        return id;
      } catch (error) {
        await client.query('rollback');
        throw error;
      } finally {
        client.release();
      }
    }

    /**
     * Reads who owns a space and whether it awaits an owner, as the migrator role.
     *
     * @param organizationId - Organization of the space.
     * @param spaceId - The space.
     * @returns The owner and the awaiting flag.
     */
    async function storedSpace(
      organizationId: string,
      spaceId: string,
    ): Promise<{ readonly owner: string; readonly awaiting: boolean } | null> {
      const client = await migrator.connect();
      try {
        await client.query('begin');
        await client.query(`select set_config('app.system_access', 'on', true)`);
        const result = await client.query<{ owner: string; awaiting: boolean }>(
          `select owner_user_id::text as owner, awaiting_owner as awaiting
             from spaces where organization_id = $1 and id = $2`,
          [organizationId, spaceId],
        );
        await client.query('commit');
        return result.rows[0] ?? null;
      } finally {
        client.release();
      }
    }

    /**
     * Reads the states of the owner-handover jobs of an organization, whatever its spelling in
     * the envelope of the job.
     *
     * @param organizationId - The organization.
     * @returns The states, oldest job first.
     */
    async function ownerHandoverStates(organizationId: string): Promise<JobState[]> {
      return (await ownerHandoverJobs(organizationId)).map((job) => job.state);
    }

    /**
     * Reads the owner-handover jobs of an organization with their retry limit, whatever its
     * spelling in the envelope of the job.
     *
     * @param organizationId - The organization.
     * @returns The jobs, oldest first.
     */
    async function ownerHandoverJobs(
      organizationId: string,
    ): Promise<{ readonly state: JobState; readonly retry_limit: number }[]> {
      const result = await migrator.query<{ state: JobState; retry_limit: number }>(
        `select state, retry_limit from pgboss.job
          where name = 'task.clean-up-removed-member'
            and data -> 'payload' ->> 'kind' = 'owner-handover'
            and lower(data ->> 'organizationId') = $1
          order by created_on, id`,
        [organizationId],
      );
      return result.rows;
    }

    /**
     * Waits until an organization has `count` owner-handover jobs, all completed.
     *
     * @param organizationId - The organization.
     * @param count - How many jobs it must have.
     */
    async function ownerHandoversCompleted(organizationId: string, count: number): Promise<void> {
      await vi.waitFor(
        async () => {
          expect(await ownerHandoverStates(organizationId)).toEqual(
            Array.from({ length: count }, () => 'completed'),
          );
        },
        { timeout: 60_000, interval: 250 },
      );
    }

    /**
     * Seeds an organization owned by Camille Martin, with Inès Robert as `role` and Hugo Dubois as a
     * member, then a space awaiting an owner, once the handover of Camille Martin's join completed.
     *
     * @param organizationId - The organization.
     * @param inesRole - The role of Inès Robert.
     * @returns The id of the space awaiting an owner.
     */
    async function seedOrganization(organizationId: string, inesRole: MemberRole): Promise<string> {
      await emit({
        kind: 'joined',
        organizationId,
        person: handoverMembers.camille(organizationId),
        role: 'owner',
        version: 1,
      });
      await emit({
        kind: 'joined',
        organizationId,
        person: handoverMembers.ines(organizationId),
        role: inesRole,
        version: 1,
      });
      await emit({
        kind: 'joined',
        organizationId,
        person: handoverMembers.hugo(organizationId),
        role: 'member',
        version: 1,
      });
      await ownerHandoversCompleted(organizationId, 1);
      return seedAwaitingSpace(organizationId);
    }

    it('commits a transfer whose envelope spells the organization in upper case on its first delivery, then hands the awaiting space to the new owner', async () => {
      const organizationId = handoverOrganizations.upperCaseTransfer;
      const camille = handoverMembers.camille(organizationId);
      const ines = handoverMembers.ines(organizationId);
      const spaceId = await seedOrganization(organizationId, 'admin');
      const redelivered = consumerInfo(transferHandler).num_redelivered;

      const published = await emitTransfer({
        organizationId: organizationId.toUpperCase(),
        newOwner: { person: ines, membershipVersion: 2 },
        previousOwner: { person: camille, membershipVersion: 2 },
      });

      expect(consumerInfo(transferHandler).num_redelivered).toBe(redelivered);
      const processed = await migrator.query<{ rows: number }>(
        `select count(*)::int as rows from processed_events
          where consumer = 'task-service__project-ownership-transferred' and event_id = $1`,
        [published.id],
      );
      expect(processed.rows).toEqual([{ rows: 1 }]);
      expect(await findOwner(organizationId)).toEqual(ines);
      await ownerHandoversCompleted(organizationId, 2);
      expect(await storedSpace(organizationId, spaceId)).toEqual({
        owner: ines.userId,
        awaiting: false,
      });
      const client = await migrator.connect();
      try {
        await client.query('begin');
        await client.query(`select set_config('app.system_access', 'on', true)`);
        const outbox = await client.query<{ organization_id: string }>(
          `select organization_id::text as organization_id from outbox_events
            where event_name = 'space.updated.v1' and payload ->> 'spaceId' = $1`,
          [spaceId],
        );
        await client.query('commit');
        expect(outbox.rows).toEqual([{ organization_id: organizationId }]);
      } finally {
        client.release();
      }
    });

    it('commits a join that makes someone owner with an upper-case organization on its first delivery, then hands the awaiting space over', async () => {
      const organizationId = handoverOrganizations.upperCaseJoin;
      const hugo = handoverMembers.hugo(organizationId);
      const camille = handoverMembers.camille(organizationId);
      await emit({ kind: 'joined', organizationId, person: hugo, role: 'member', version: 1 });
      const spaceId = await seedAwaitingSpace(organizationId);
      const redelivered = consumerInfo('project-member-joined').num_redelivered;

      await emit({
        kind: 'joined',
        organizationId: organizationId.toUpperCase(),
        person: camille,
        role: 'owner',
        version: 1,
      });

      expect(consumerInfo('project-member-joined').num_redelivered).toBe(redelivered);
      await ownerHandoversCompleted(organizationId, 1);
      expect(await storedSpace(organizationId, spaceId)).toEqual({
        owner: camille.userId,
        awaiting: false,
      });
    });

    it('retries the job of the later transfer while two owners remain, and hands the awaiting space to the last owner only, when two transfers arrive in reverse order', async () => {
      const organizationId = handoverOrganizations.reversedTransfers;
      const camille = handoverMembers.camille(organizationId);
      const ines = handoverMembers.ines(organizationId);
      const hugo = handoverMembers.hugo(organizationId);
      const spaceId = await seedOrganization(organizationId, 'member');

      // Camille Martin to Inès Robert (versions 2 and 2), then Inès Robert to Hugo Dubois
      // (versions 3 and 2), delivered second first: the copy holds Camille Martin and Hugo Dubois
      // as owners until the first transfer arrives.
      await emitTransfer({
        organizationId,
        newOwner: { person: hugo, membershipVersion: 2 },
        previousOwner: { person: ines, membershipVersion: 3 },
      });
      await vi.waitFor(
        async () => {
          expect(await ownerHandoverJobs(organizationId)).toEqual([
            { state: 'completed', retry_limit: 8 },
            { state: 'retry', retry_limit: 8 },
          ]);
        },
        { timeout: 60_000, interval: 250 },
      );

      expect(await findOwner(organizationId)).toBeNull();
      expect(await storedSpace(organizationId, spaceId)).toEqual({
        owner: formerMemberUserId,
        awaiting: true,
      });

      await emitTransfer({
        organizationId,
        newOwner: { person: ines, membershipVersion: 2 },
        previousOwner: { person: camille, membershipVersion: 2 },
      });
      // The job of the first transfer hands the space over; the retried one then finds none left.
      await vi.waitFor(
        async () => {
          expect(await storedSpace(organizationId, spaceId)).toEqual({
            owner: hugo.userId,
            awaiting: false,
          });
        },
        { timeout: 60_000, interval: 250 },
      );
      await vi.waitFor(
        async () => {
          expect(await ownerHandoverStates(organizationId)).toEqual([
            'completed',
            'completed',
            'completed',
          ]);
        },
        { timeout: 120_000, interval: 500 },
      );

      expect(await findOwner(organizationId)).toEqual(hugo);
      expect(await storedMember(organizationId, ines.memberId)).toMatchObject({
        role: 'admin',
        version: 3,
      });
      expect(await storedSpace(organizationId, spaceId)).toEqual({
        owner: hugo.userId,
        awaiting: false,
      });
    }, 240_000);

    it('makes a transfer wait for a handover batch in progress, which hands to the owner it read', async () => {
      const organizationId = handoverOrganizations.batchFirst;
      const camille = handoverMembers.camille(organizationId);
      const ines = handoverMembers.ines(organizationId);
      const spaceId = await seedOrganization(organizationId, 'admin');
      const tenant = service().get(TenantTransactionRunner);
      const handOver = service().get(HandOverAwaitingSpaces);
      const apply = service().get(ApplyMembershipChange);
      let release: () => void = () => undefined;
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      let batchOutcome: unknown;
      let batchDone: () => void = () => undefined;
      const batched = new Promise<void>((resolve) => {
        batchDone = resolve;
      });
      let transferred = false;

      // The batch commits only once released: it holds the ownership lock until then.
      const batch = runWithOrganizationContext(contextOf(organizationId), () =>
        tenant.run(async () => {
          batchOutcome = await handOver.execute({ organizationId });
          batchDone();
          await released;
        }),
      );
      try {
        await batched;
        expect(batchOutcome).toEqual({ outcome: 'handed-over', handedOver: 1 });
        // The two changes of a transfer, in one transaction, as ApplyOwnershipTransfer runs them.
        const transfer = runWithOrganizationContext(contextOf(organizationId), () =>
          tenant.run(async () => {
            for (const change of [
              { person: camille, role: 'admin' },
              { person: ines, role: 'owner' },
            ] as const) {
              await apply.execute({
                kind: 'role-changed',
                organizationId,
                memberId: change.person.memberId,
                userId: change.person.userId,
                role: change.role,
                version: 2,
                occurredAt: new Date(),
              });
            }
          }),
        ).then(() => {
          transferred = true;
        });

        await vi.waitFor(async () => {
          expect(await waitingLocks()).toBeGreaterThanOrEqual(1);
        }, waitOptions);
        expect(transferred).toBe(false);
        expect(await findOwner(organizationId)).toEqual(camille);

        release();
        await Promise.all([batch, transfer]);
      } finally {
        release();
        await batch;
      }

      expect(transferred).toBe(true);
      expect(await storedSpace(organizationId, spaceId)).toEqual({
        owner: camille.userId,
        awaiting: false,
      });
      expect(await findOwner(organizationId)).toEqual(ines);
    });

    it('makes a handover batch wait for a transfer in progress, then hand to the new owner', async () => {
      const organizationId = handoverOrganizations.transferFirst;
      const camille = handoverMembers.camille(organizationId);
      const ines = handoverMembers.ines(organizationId);
      const spaceId = await seedOrganization(organizationId, 'admin');
      const tenant = service().get(TenantTransactionRunner);
      const handOver = service().get(HandOverAwaitingSpaces);
      const apply = service().get(ApplyMembershipChange);
      let release: () => void = () => undefined;
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      let appliedDone: () => void = () => undefined;
      const applied = new Promise<void>((resolve) => {
        appliedDone = resolve;
      });
      let batchOutcome: unknown;

      // The transfer commits only once released: it holds the ownership lock until then.
      const transfer = runWithOrganizationContext(contextOf(organizationId), () =>
        tenant.run(async () => {
          for (const change of [
            { person: camille, role: 'admin' },
            { person: ines, role: 'owner' },
          ] as const) {
            await apply.execute({
              kind: 'role-changed',
              organizationId,
              memberId: change.person.memberId,
              userId: change.person.userId,
              role: change.role,
              version: 2,
              occurredAt: new Date(),
            });
          }
          appliedDone();
          await released;
        }),
      );
      try {
        await applied;
        const batch = runWithOrganizationContext(contextOf(organizationId), () =>
          handOver.execute({ organizationId }),
        ).then((outcome) => {
          batchOutcome = outcome;
        });

        await vi.waitFor(async () => {
          expect(await waitingLocks()).toBeGreaterThanOrEqual(1);
        }, waitOptions);
        expect(batchOutcome).toBeUndefined();

        release();
        await Promise.all([transfer, batch]);
      } finally {
        release();
        await transfer;
      }

      expect(batchOutcome).toEqual({ outcome: 'handed-over', handedOver: 1 });
      expect(await storedSpace(organizationId, spaceId)).toEqual({
        owner: ines.userId,
        awaiting: false,
      });
    });

    it('enqueues an owner-handover job with the clean-up batch that leaves a space awaiting an owner, retries it a bounded number of times while no owner is known, and hands the space over once one is', async () => {
      const organizationId = handoverOrganizations.cleanUpTrigger;
      const camille = handoverMembers.camille(organizationId);
      const hugo = handoverMembers.hugo(organizationId);
      await emit({ kind: 'joined', organizationId, person: hugo, role: 'member', version: 1 });
      const client = await migrator.connect();
      let spaceId = '';
      try {
        await client.query('begin');
        await client.query(`select set_config('app.system_access', 'on', true)`);
        const inserted = await client.query<{ id: string }>(
          `insert into spaces (organization_id, name, prefix, color, visibility, owner_user_id, statuses)
           values ($1, 'Carnet', 'CRN', 'violet', 'private', $2, $3)
           returning id::text as id`,
          [organizationId, hugo.userId, JSON.stringify(DEFAULT_SPACE_STATUSES)],
        );
        await client.query('commit');
        spaceId = inserted.rows[0]?.id ?? '';
      } finally {
        client.release();
      }

      // No owner is known: the clean-up marks the space awaiting one and enqueues the job.
      await emit({ kind: 'removed', organizationId, person: hugo, role: 'member', version: 2 });
      await vi.waitFor(
        async () => {
          expect(await storedSpace(organizationId, spaceId)).toEqual({
            owner: hugo.userId,
            awaiting: true,
          });
          expect(await ownerHandoverJobs(organizationId)).toEqual([
            { state: 'retry', retry_limit: 8 },
          ]);
        },
        { timeout: 60_000, interval: 250 },
      );

      await emit({ kind: 'joined', organizationId, person: camille, role: 'owner', version: 1 });

      await vi.waitFor(
        async () => {
          expect(await storedSpace(organizationId, spaceId)).toEqual({
            owner: camille.userId,
            awaiting: false,
          });
        },
        { timeout: 60_000, interval: 250 },
      );
      await vi.waitFor(
        async () => {
          expect(await ownerHandoverStates(organizationId)).toEqual(['completed', 'completed']);
        },
        { timeout: 120_000, interval: 500 },
      );
    }, 240_000);

    it('commits the transfer while a lock holds the awaiting space, and only the handover job is retried', async () => {
      const organizationId = handoverOrganizations.lockedHandover;
      const camille = handoverMembers.camille(organizationId);
      const ines = handoverMembers.ines(organizationId);
      const spaceId = await seedOrganization(organizationId, 'admin');
      const redelivered = consumerInfo(transferHandler).num_redelivered;
      const blocker = await migrator.connect();
      try {
        await blocker.query('begin');
        await blocker.query(`select set_config('app.system_access', 'on', true)`);
        await blocker.query(
          `select 1 from spaces where organization_id = $1 and id = $2 for update`,
          [organizationId, spaceId],
        );

        await emitTransfer({
          organizationId,
          newOwner: { person: ines, membershipVersion: 2 },
          previousOwner: { person: camille, membershipVersion: 2 },
        });

        expect(consumerInfo(transferHandler).num_redelivered).toBe(redelivered);
        expect(await findOwner(organizationId)).toEqual(ines);
        expect(await findMember(organizationId, camille.userId)).toEqual({
          memberId: camille.memberId,
          role: 'admin',
        });
        await vi.waitFor(
          async () => {
            expect(await ownerHandoverStates(organizationId)).toEqual(['completed', 'retry']);
          },
          { timeout: 60_000, interval: 250 },
        );
        expect(await storedSpace(organizationId, spaceId)).toEqual({
          owner: formerMemberUserId,
          awaiting: true,
        });
      } finally {
        await blocker.query('rollback');
        blocker.release();
      }

      await ownerHandoversCompleted(organizationId, 2);
      expect(await storedSpace(organizationId, spaceId)).toEqual({
        owner: ines.userId,
        awaiting: false,
      });
      expect(await findOwner(organizationId)).toEqual(ines);
    });
  });

  describe('the NATS grants of the task user', () => {
    const inbox = ['--inbox-prefix', '_INBOX.task'] as const;

    it('reads a consumer it is granted, by its exact name', () => {
      expect(
        brokerAccepts(
          task,
          ...inbox,
          'consumer',
          'info',
          'EVENTS',
          'task-service__project-member-joined',
        ),
      ).toBe(true);
    });

    it('creates and reads no consumer under a name it is not granted', () => {
      const name = 'task-service__not-granted';

      // Created by the task user: refused, and nothing exists afterwards.
      expect(
        brokerAccepts(
          task,
          ...inbox,
          'consumer',
          'add',
          'EVENTS',
          name,
          '--pull',
          '--filter',
          'evt.member.joined.v1',
          '--defaults',
        ),
      ).toBe(false);
      expect(brokerAccepts({}, 'consumer', 'info', 'EVENTS', name)).toBe(false);

      // Created by the admin: it exists, and the task user is still refused its information.
      expect(
        brokerAccepts(
          {},
          'consumer',
          'add',
          'EVENTS',
          name,
          '--pull',
          '--filter',
          'evt.member.joined.v1',
          '--defaults',
        ),
      ).toBe(true);
      try {
        expect(brokerAccepts({}, 'consumer', 'info', 'EVENTS', name)).toBe(true);
        expect(brokerAccepts(task, ...inbox, 'consumer', 'info', 'EVENTS', name)).toBe(false);
      } finally {
        brokerAccepts({}, 'consumer', 'rm', '--force', 'EVENTS', name);
      }
    });

    it('binds the creation of a granted consumer to its own filter', () => {
      const name = 'task-service__project-member-joined';
      const createSubject = `$JS.API.CONSUMER.CREATE.EVENTS.${name}`;
      const body = JSON.stringify({ stream_name: 'EVENTS', action: 'create' });
      const refusal = /permissions violation for publish to/iu;

      // The control: the broker lets the request through on the granted subject and answers it.
      expect(
        brokerOutput(task, ...inbox, 'request', `${createSubject}.evt.member.joined.v1`, body),
      ).not.toMatch(refusal);

      // The command line addresses `<name>.<filter>`: another filter is another subject, refused.
      const withAnotherFilter = brokerOutput(
        task,
        ...inbox,
        'consumer',
        'add',
        'EVENTS',
        name,
        '--pull',
        '--filter',
        'evt.user.email-changed.v1',
        '--defaults',
        '--trace',
      );
      expect(withAnotherFilter).toMatch(refusal);
      expect(withAnotherFilter).toContain(`"${createSubject}.evt.user.email-changed.v1"`);
      // The same name with no filter, through the durable endpoint, or under a wildcard: refused.
      for (const subject of [
        createSubject,
        `$JS.API.CONSUMER.DURABLE.CREATE.EVENTS.${name}`,
        `${createSubject}.evt.>`,
      ]) {
        expect(brokerOutput(task, ...inbox, 'request', subject, body), subject).toMatch(refusal);
      }

      // Nothing changed the consumer the service created.
      expect(consumerInfo('project-member-joined').config).toMatchObject({
        filter_subject: 'evt.member.joined.v1',
        max_deliver: 32,
      });
    });
  });

  // Last: the event of this test is never acknowledged, so its consumer keeps one message pending
  // and redelivers it for hours, which no later test of the file may wait on.
  describe('an event that the copy refuses', () => {
    it('leaves no processed id and no change behind: its transaction rolls back and the event stays pending', async () => {
      const before = await storedMember(atelierNordId, hugoDubois.memberId);
      expect(before).toMatchObject({ user_id: hugoDubois.userId, role: 'admin', version: 3 });
      const poison = toPublishedEvent({
        kind: 'role-changed',
        organizationId: atelierNordId,
        // The membership of Hugo Dubois, named with the account of Léa Petit: a mismatch.
        person: { userId: leaPetit.userId, memberId: hugoDubois.memberId },
        role: 'guest',
        version: 9,
      });
      const delivered = consumerInfo('project-member-role-changed').delivered.consumer_seq;

      publish(poison, poison.id);

      // Delivered, refused, and delivered again: never acknowledged.
      await vi.waitFor(() => {
        const info = consumerInfo('project-member-role-changed');
        expect(info.delivered.consumer_seq).toBeGreaterThan(delivered);
        expect(info.num_redelivered).toBeGreaterThanOrEqual(1);
        expect(info.num_ack_pending).toBe(1);
      }, waitOptions);

      const processed = await migrator.query<{ rows: number }>(
        `select count(*)::int as rows from processed_events
          where consumer = 'task-service__project-member-role-changed' and event_id = $1`,
        [poison.id],
      );
      expect(processed.rows).toEqual([{ rows: 0 }]);
      expect(await storedMember(atelierNordId, hugoDubois.memberId)).toEqual(before);
    });
  });

  // Last for the consumer of the transfers, for the same reason: the transfer stays pending.
  describe('a transfer that the copy refuses for one of its two memberships', () => {
    it('applies neither change: the change already made rolls back with the refused one, and the event stays pending', async () => {
      const { camille, ines } = transferMembers;
      const before = [
        await storedMember(transferOrganizationId, ines.memberId),
        await storedMember(transferOrganizationId, camille.memberId),
      ];
      expect(before).toMatchObject([
        { role: 'owner', version: 3 },
        { role: 'admin', version: 2 },
      ]);
      // Inès Robert's demotion is valid and applied first; Camille Martin's membership is named
      // with the account of Léa Petit, a mismatch the copy refuses.
      const poison = toPublishedTransfer({
        organizationId: transferOrganizationId,
        newOwner: {
          person: { userId: leaPetit.userId, memberId: camille.memberId },
          membershipVersion: 3,
        },
        previousOwner: { person: ines, membershipVersion: 4 },
      });
      const delivered = consumerInfo(transferHandler).delivered.consumer_seq;

      publishTransfer(poison, poison.id);

      await vi.waitFor(() => {
        const info = consumerInfo(transferHandler);
        expect(info.delivered.consumer_seq).toBeGreaterThan(delivered);
        expect(info.num_redelivered).toBeGreaterThanOrEqual(1);
        expect(info.num_ack_pending).toBe(1);
      }, waitOptions);

      const processed = await migrator.query<{ rows: number }>(
        `select count(*)::int as rows from processed_events
          where consumer = 'task-service__project-ownership-transferred' and event_id = $1`,
        [poison.id],
      );
      expect(processed.rows).toEqual([{ rows: 0 }]);
      expect([
        await storedMember(transferOrganizationId, ines.memberId),
        await storedMember(transferOrganizationId, camille.memberId),
      ]).toEqual(before);
      expect(await findOwner(transferOrganizationId)).toEqual(ines);
    });
  });
});
