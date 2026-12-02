import { organizationPolicy } from '@cadenway/nest-common/database';
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * The deletion state of each organization a deletion event or the tombstone export reached: the
 * highest `deletionSequence` applied, whether its public intake forms are stopped, the `deleteAt` of
 * the scheduling that stopped them (`stop_delete_at`, meaningful only while the intake is stopped
 * without tombstone: a version without it leaves it behind at a transition), and its
 * tombstone (`deleted_at`), kept for good after the erasure (`erased_at`) so a late event is
 * dropped. One row per organization, keyed by it, with forced row-level security; the recovery
 * writes it in a system transaction.
 */
export const organizationDeletions = pgTable(
  'organization_deletions',
  {
    organizationId: uuid('organization_id').primaryKey(),
    appliedSequence: integer('applied_sequence').notNull().default(0),
    intakeStopped: boolean('intake_stopped').notNull().default(false),
    stopDeleteAt: timestamp('stop_delete_at', { withTimezone: true, precision: 3 }),
    deletedAt: timestamp('deleted_at', { withTimezone: true, precision: 3 }),
    erasedAt: timestamp('erased_at', { withTimezone: true, precision: 3 }),
    createdAt: timestamp('created_at', { withTimezone: true, precision: 3 }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (table) => [
    check('organization_deletions_sequence_check', sql`${table.appliedSequence} >= 0`),
    check(
      'organization_deletions_tombstone_check',
      sql`(${table.deletedAt} is null or ${table.intakeStopped}) and (${table.erasedAt} is null or ${table.deletedAt} is not null)`,
    ),
    // The recovery lists, across organizations, the stops whose deletion is a day overdue.
    index('organization_deletions_stop_delete_at_index')
      .on(table.stopDeleteAt, table.organizationId)
      .where(sql`${table.stopDeleteAt} is not null`),
    organizationPolicy('organization_deletions_organization_isolation'),
  ],
);
