import type { TransactionDatabase } from '@cadenway/nest-common/database';
import { and, asc, eq, gt, isNull, ne, or, sql } from 'drizzle-orm';

import type { OrganizationDeletionRepository } from '../../../../../application/ports/outbound/persistence/deletion/organization-deletion-repository.port.js';
import { OrganizationDeletion } from '../../../../../domain/aggregates/deletion/organization-deletion.aggregate.js';
import { organizationDeletions } from '../../schemas/deletion/organization-deletion.schema.js';

/** The row of `organization_deletions` the repository maps. */
type OrganizationDeletionRow = typeof organizationDeletions.$inferSelect;

/**
 * Maps a stored row to the aggregate, which refuses a row that breaks an invariant. `stop_delete_at`
 * counts only while the intake is stopped without tombstone by the scheduling that wrote it
 * (`stop_sequence` equal to `applied_sequence`): the version before these columns leaves them behind
 * when it cancels, schedules again or deletes, so they hold no database check.
 */
function toState(row: OrganizationDeletionRow): OrganizationDeletion {
  return OrganizationDeletion.restore({
    organizationId: row.organizationId,
    appliedSequence: row.appliedSequence,
    intakeStopped: row.intakeStopped,
    stopDeleteAt:
      row.intakeStopped && row.deletedAt === null && row.stopSequence === row.appliedSequence
        ? row.stopDeleteAt
        : null,
    finalDeletionObserved: row.finalDeletionObserved,
    finalSequence: row.finalSequence,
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
    const {
      organizationId,
      appliedSequence,
      intakeStopped,
      stopDeleteAt,
      finalDeletionObserved,
      finalSequence,
      deletedAt,
      erasedAt,
    } = state.snapshot;
    await this.db
      .update(organizationDeletions)
      .set({
        appliedSequence,
        intakeStopped,
        stopDeleteAt,
        stopSequence: stopDeleteAt === null ? null : appliedSequence,
        finalDeletionObserved,
        finalSequence,
        deletedAt,
        erasedAt,
        updatedAt: sql`now()`,
      })
      .where(eq(organizationDeletions.organizationId, organizationId));
  }

  /** Stamps the row, locked by `lock`, with the start of the full scan that listed it. */
  public async markListedAsPending(organizationId: string, scanStartedAt: Date): Promise<void> {
    await this.db
      .update(organizationDeletions)
      .set({ pendingScanStartedAt: scanStartedAt })
      .where(eq(organizationDeletions.organizationId, organizationId));
  }

  /**
   * Pages the stops without tombstone nor fence that the pending-deletion export of the full scan
   * did not stamp, by ascending organization, on the partial index of the open stops.
   */
  public async listUnlistedStops(
    scanStartedAt: Date,
    after: string | null,
    limit: number,
  ): Promise<readonly string[]> {
    const rows = await this.db
      .select({ organizationId: organizationDeletions.organizationId })
      .from(organizationDeletions)
      .where(
        and(
          eq(organizationDeletions.intakeStopped, true),
          isNull(organizationDeletions.deletedAt),
          eq(organizationDeletions.finalDeletionObserved, false),
          or(
            isNull(organizationDeletions.pendingScanStartedAt),
            ne(organizationDeletions.pendingScanStartedAt, scanStartedAt),
          ),
          after === null ? undefined : gt(organizationDeletions.organizationId, after),
        ),
      )
      .orderBy(asc(organizationDeletions.organizationId))
      .limit(limit);
    return rows.map((row) => row.organizationId);
  }
  // #endregion
}
