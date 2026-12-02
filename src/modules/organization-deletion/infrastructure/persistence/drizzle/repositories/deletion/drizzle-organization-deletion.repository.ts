import type { TransactionDatabase } from '@cadenway/nest-common/database';
import { eq, sql } from 'drizzle-orm';

import type { OrganizationDeletionRepository } from '../../../../../application/ports/outbound/persistence/deletion/organization-deletion-repository.port.js';
import { OrganizationDeletion } from '../../../../../domain/aggregates/deletion/organization-deletion.aggregate.js';
import { organizationDeletions } from '../../schemas/deletion/organization-deletion.schema.js';

/** The row of `organization_deletions` the repository maps. */
type OrganizationDeletionRow = typeof organizationDeletions.$inferSelect;

/** Maps a stored row to the aggregate, which refuses a row that breaks an invariant. */
function toState(row: OrganizationDeletionRow): OrganizationDeletion {
  return OrganizationDeletion.restore({
    organizationId: row.organizationId,
    appliedSequence: row.appliedSequence,
    intakeStopped: row.intakeStopped,
    deletedAt: row.deletedAt,
    erasedAt: row.erasedAt,
  });
}

/**
 * The key of the transaction-scoped advisory lock that serializes the deletion of an organization
 * with the writes that must not outlive it: `hashtextextended` of this text, the organization in
 * lower case.
 */
function deletionLockKey(organizationId: string): string {
  return `organization-deletion:${organizationId.toLowerCase()}`;
}

/**
 * `OrganizationDeletionRepository` on Drizzle, bound to one transaction: a tenant one, where
 * row-level security limits the rows to the organization of the context, or a system one for the
 * recovery. Every statement filters on the organization explicitly.
 *
 * A row lock cannot hold an organization no event reached yet (there is no row to lock), so every
 * deletion transition takes the transaction-scoped advisory lock of the organization exclusively
 * before its row, and every write that must not outlive the deletion (a member event, a public
 * intake write) takes it shared before reading the state: the reader either commits before the
 * transition, which then sees and erases what it wrote, or waits for its commit and reads it. In
 * read committed, the read after the wait sees the committed transition.
 */
export class DrizzleOrganizationDeletionRepository implements OrganizationDeletionRepository {
  // #region Constructor
  /** Binds the repository to the query builders of the transaction. */
  public constructor(private readonly db: TransactionDatabase) {}
  // #endregion

  // #region Methods
  /**
   * Takes the deletion lock of the organization exclusively, inserts the initial row when missing,
   * then locks the row.
   */
  public async lock(organizationId: string): Promise<OrganizationDeletion> {
    await this.db.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${deletionLockKey(organizationId)}, 0))`,
    );
    await this.db
      .insert(organizationDeletions)
      .values({ organizationId })
      .onConflictDoNothing({ target: organizationDeletions.organizationId });
    const [row] = await this.db
      .select()
      .from(organizationDeletions)
      .where(eq(organizationDeletions.organizationId, organizationId))
      .for('update');
    if (row === undefined) throw new Error('The organization deletion state vanished.');
    return toState(row);
  }

  /**
   * Reads the state. With `shared`, first takes the deletion lock of the organization shared,
   * creates the initial row when missing and reads the row `FOR SHARE`: in read committed the read
   * after a wait sees the committed transition; in repeatable read, a transition committed after
   * the snapshot makes the insert or the row lock fail with a serialization error, so the caller's
   * transaction is retried on a fresh snapshot instead of reading a stale state.
   */
  public async find(
    organizationId: string,
    lock: 'shared' | 'none',
  ): Promise<OrganizationDeletion | null> {
    if (lock === 'none') {
      const [row] = await this.db
        .select()
        .from(organizationDeletions)
        .where(eq(organizationDeletions.organizationId, organizationId));
      return row === undefined ? null : toState(row);
    }
    await this.db.execute(
      sql`select pg_advisory_xact_lock_shared(hashtextextended(${deletionLockKey(organizationId)}, 0))`,
    );
    await this.db
      .insert(organizationDeletions)
      .values({ organizationId })
      .onConflictDoNothing({ target: organizationDeletions.organizationId });
    const [row] = await this.db
      .select()
      .from(organizationDeletions)
      .where(eq(organizationDeletions.organizationId, organizationId))
      .for('share');
    return row === undefined ? null : toState(row);
  }

  /** Writes the state of a locked row. */
  public async save(state: OrganizationDeletion): Promise<void> {
    const { organizationId, appliedSequence, intakeStopped, deletedAt, erasedAt } = state.snapshot;
    await this.db
      .update(organizationDeletions)
      .set({ appliedSequence, intakeStopped, deletedAt, erasedAt, updatedAt: sql`now()` })
      .where(eq(organizationDeletions.organizationId, organizationId));
  }
  // #endregion
}
