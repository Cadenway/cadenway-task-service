import type { TenantTransactionRunner } from '@cadenway/nest-common/database';
import { sql } from 'drizzle-orm';

import type { OrganizationContentCounts } from '../../../../../application/models/counts/organization-content-counts.model.js';
import type { OrganizationContentCounter } from '../../../../../application/ports/outbound/persistence/counts/organization-content-counter.port.js';

/**
 * Class SqlOrganizationContentCounter
 *
 * @description
 * `OrganizationContentCounter` in one SQL statement over the spaces and tasks of the organization
 * of the context, in a read-only, repeatable-read tenant transaction (the membership check of the
 * use case joins it). A space counts when it is not deleted; a task counts when it is not in the
 * trash and its list is not deleted (the tasks of a deleted list are on their way to the trash),
 * subtasks and archived tasks included. The counts walk the organization's rows through the
 * indexes that start with `organization_id`; they grow with its size, which the deletion impact
 * reads once per confirmation.
 */
export class SqlOrganizationContentCounter implements OrganizationContentCounter {
  // #region Constructor
  /** Binds the counter to the tenant runner. */
  public constructor(private readonly tenant: TenantTransactionRunner) {}
  // #endregion

  // #region Methods
  /** Opens the snapshot and hands the count to `work`. */
  public read<TResult>(
    work: (count: () => Promise<OrganizationContentCounts>) => Promise<TResult>,
  ): Promise<TResult> {
    return this.tenant.run(
      ({ db, organizationId }) =>
        work(async (): Promise<OrganizationContentCounts> => {
          if (organizationId === null) throw new Error('The counts need an organization.');
          const result = await db.execute<{ readonly spaces: number; readonly tasks: number }>(sql`
            select
              (select count(*)::int from spaces
                where organization_id = ${organizationId} and deleted_at is null) as spaces,
              (select count(*)::int from tasks as task
                join lists as list
                  on list.organization_id = task.organization_id and list.id = task.list_id
                where task.organization_id = ${organizationId}
                  and task.trash_entry_id is null
                  and list.deleted_at is null) as tasks
          `);
          const [row] = result.rows;
          if (row === undefined) throw new Error('The counts returned no row.');
          return { spaces: row.spaces, tasks: row.tasks };
        }),
      { readOnly: true, isolationLevel: 'repeatable read' },
    );
  }
  // #endregion
}
