import { sql } from 'drizzle-orm';
import { boolean, check, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

/**
 * The position of the recovery of missed deletions in the tombstone export of organization-service:
 * one row, without organization (the export spans every organization), holding the opaque cursor of
 * the page to read (null for the first page), the start of the full scan in progress, the step of
 * its reconciliation of the intake stops (`pending` or `lookup`) with that step's cursor, and the
 * start of the last full scan that finished its reconciliation.
 */
export const organizationDeletionRecovery = pgTable(
  'organization_deletion_recovery',
  {
    singleton: boolean('singleton').primaryKey(),
    cursor: text('cursor'),
    reconciliationPhase: text('reconciliation_phase'),
    reconciliationCursor: text('reconciliation_cursor'),
    fullScanStartedAt: timestamp('full_scan_started_at', { withTimezone: true, precision: 3 }),
    lastFullScanAt: timestamp('last_full_scan_at', { withTimezone: true, precision: 3 }),
    updatedAt: timestamp('updated_at', { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (table) => [
    check('organization_deletion_recovery_singleton_check', sql`${table.singleton}`),
    check(
      'organization_deletion_recovery_cursor_check',
      sql`${table.cursor} is null or char_length(${table.cursor}) between 1 and 1024`,
    ),
    check(
      'organization_deletion_recovery_reconciliation_check',
      sql`(${table.reconciliationPhase} is null or ${table.reconciliationPhase} in ('pending', 'lookup')) and (${table.reconciliationCursor} is null or (${table.reconciliationPhase} is not null and char_length(${table.reconciliationCursor}) between 1 and 1024))`,
    ),
  ],
);
