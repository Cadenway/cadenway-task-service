import type { TenantTransactionRunner, TransactionDatabase } from '@cadenway/nest-common/database';
import { sql } from 'drizzle-orm';

import type { OrganizationErasureBatch } from '../../../../../application/models/erasure/organization-erasure-batch.model.js';
import type { OrganizationDataEraser } from '../../../../../application/ports/outbound/persistence/erasure/organization-data-eraser.port.js';

/**
 * Constant BATCH_ROWS
 *
 * @description
 * Rows one batch removes from one table at most (tasks: leaves, each with its activity, checklist,
 * assignees and labels, and what cascades from it).
 *
 * @type {number}
 */
const BATCH_ROWS: number = 500;

/**
 * Class SqlOrganizationDataEraser
 *
 * @description
 * `OrganizationDataEraser` in SQL over every tenant table of the service, in the order of
 * `SqlOrganizationDataEraser.order`. The erasure of a deleted organization is the one write that spans
 * every module's tables: a wholesale removal of a tenant, with no rule of a module to apply and no
 * event to emit, so it runs here as plain statements rather than through one batch operation per
 * module.
 *
 * Each batch is one tenant transaction of the organization of the job context, where row-level
 * security keeps every statement in that organization besides its explicit filter. It first removes
 * the jobs of the organization still waiting in the queues of the service (not the running ones,
 * nor the erasure's own), then takes the first table that still holds rows of it and removes up to
 * 500 of them. Tasks are removed leaves first (no subtask and no archive member left), so their
 * self references hold; the rows that reference a task without cascade go in the same statement
 * order and transaction. A batch that finds nothing anywhere answers `none-left`.
 */
export class SqlOrganizationDataEraser implements OrganizationDataEraser {
  // #region Properties
  /**
   * Every tenant table of the service the erasure of a deleted organization empties, in the order
   * its foreign keys require (children before their parents), with `tasks` erased leaves first.
   * Tables whose rows a parent removes by cascade still come before it, so each batch stays
   * bounded. `organization_members`, the copy of the memberships, comes last. Two tables holding
   * an `organization_id` stay: `organization_deletions`, the tombstone kept for good, and
   * `outbox_events`, whose pending rows the relay still publishes and whose sent rows the kit's
   * retention removes. `tests/organization-deletion.int-spec.ts` checks that this list and these
   * two cover every table of the database with an `organization_id`: a new tenant table must be
   * added here.
   */
  public static readonly order: readonly string[] = [
    'import_report_rows',
    'imports',
    'import_uploads',
    'intake_attachment_reservations',
    'intake_attachment_drafts',
    'intake_submissions',
    'intake_contacts',
    'intake_publications',
    'intake_forms',
    'access_request_attempts',
    'access_requests',
    'notification_delivery_authorization_decisions',
    'onboarding_states',
    'favorites',
    'saved_views',
    'task_templates',
    'goals',
    'task_approval_reviewers',
    'task_approval_rounds',
    'task_comments',
    'task_time_entries',
    'task_watcher_overrides',
    'task_dependencies',
    'sprint_task_history',
    'sprint_value_history',
    'activity_entries',
    'checklist_items',
    'task_assignees',
    'task_labels',
    'tasks',
    'task_custom_field_values',
    'trash_entries',
    'sprint_field_history',
    'space_custom_fields',
    'list_grants',
    'space_grants',
    'sprint_list_history',
    'lists',
    'space_prefixes',
    'spaces',
    'task_bulk_receipt_scopes',
    'idempotency_keys',
    'event_versions',
    'organization_members',
  ];
  // #endregion

  // #region Constructor
  /**
   * Binds the eraser to the tenant runner and to the job queues it clears: every declared queue
   * but the erasure's own, with their dead-letter queues.
   */
  public constructor(
    private readonly tenant: TenantTransactionRunner,
    private readonly queues: readonly string[],
  ) {}
  // #endregion

  // #region Methods
  /** Erases one batch. */
  public eraseBatch(organizationId: string): Promise<OrganizationErasureBatch> {
    return this.tenant.run(async ({ db }): Promise<OrganizationErasureBatch> => {
      const jobs: number = await this.eraseJobs(db, organizationId);
      if (jobs > 0) return { outcome: 'erased', table: 'jobs', rows: jobs };
      for (const table of SqlOrganizationDataEraser.order) {
        const rows: number =
          table === 'tasks'
            ? await this.eraseLeafTasks(db, organizationId)
            : await this.eraseRows(db, table, organizationId);
        if (rows > 0) return { outcome: 'erased', table, rows };
      }
      return { outcome: 'none-left' };
    });
  }

  /** Removes the waiting, retried, finished and dead-lettered jobs of the organization. */
  private async eraseJobs(db: TransactionDatabase, organizationId: string): Promise<number> {
    const queues: string = `{${this.queues.join(',')}}`;
    const result = await db.execute(sql`
      delete from pgboss.job
      where (name, id) in (
        select name, id from pgboss.job
        where name = any(${queues}::text[])
          and state <> 'active'
          and lower(data->>'organizationId') = ${organizationId}
        limit ${BATCH_ROWS}
      )
    `);
    return result.rowCount ?? 0;
  }

  /** Removes up to a batch of rows of one table. */
  private async eraseRows(
    db: TransactionDatabase,
    table: string,
    organizationId: string,
  ): Promise<number> {
    const target = sql.identifier(table);
    const result = await db.execute(sql`
      delete from ${target}
      where organization_id = ${organizationId}
        and ctid = any(array(
          select ctid from ${target} where organization_id = ${organizationId} limit ${BATCH_ROWS}
        ))
    `);
    return result.rowCount ?? 0;
  }

  /**
   * Removes up to a batch of tasks that no other task names as its parent or its archive root,
   * with the activity, checklist, assignees and labels that reference them without cascade; their
   * comments, time entries, approvals, dependencies, custom values, watchers and history go by
   * cascade.
   */
  private async eraseLeafTasks(db: TransactionDatabase, organizationId: string): Promise<number> {
    const leaves = await db.execute<{ readonly id: string }>(sql`
      select task.id from tasks as task
      where task.organization_id = ${organizationId}
        and not exists (
          select 1 from tasks as child
          where child.organization_id = task.organization_id and child.parent_id = task.id
        )
        and not exists (
          select 1 from tasks as member
          where member.organization_id = task.organization_id
            and member.archive_root_id = task.id
            and member.id <> task.id
        )
      limit ${BATCH_ROWS}
      for update
    `);
    const ids: readonly string[] = leaves.rows.map((row: { readonly id: string }) => row.id);
    if (ids.length === 0) return 0;
    const list: string = `{${ids.join(',')}}`;
    for (const table of ['activity_entries', 'checklist_items', 'task_assignees', 'task_labels']) {
      await db.execute(sql`
        delete from ${sql.identifier(table)}
        where organization_id = ${organizationId} and task_id = any(${list}::uuid[])
      `);
    }
    const removed = await db.execute(sql`
      delete from tasks where organization_id = ${organizationId} and id = any(${list}::uuid[])
    `);
    return removed.rowCount ?? 0;
  }
  // #endregion
}
