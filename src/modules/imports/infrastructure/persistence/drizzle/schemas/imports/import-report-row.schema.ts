import { organizationPolicy } from '@cadenway/nest-common/database';
import { sql } from 'drizzle-orm';
import { check, foreignKey, integer, pgTable, primaryKey, text, uuid } from 'drizzle-orm/pg-core';

import type { ImportIssueCode } from '../../../../../domain/value-objects/import/import-issue-code.value-object.js';
import { imports } from './import.schema.js';

/**
 * The rows of the report of a completed import, in source order (`position`), written in the
 * import's write transaction and read by `getImportReportInternal`. `source_ref` keeps the text of
 * the file as found; the report encodes it when it is written. Removed with the import.
 */
export const importReportRows = pgTable(
  'import_report_rows',
  {
    organizationId: uuid('organization_id').notNull(),
    importId: uuid('import_id').notNull(),
    position: integer('position').notNull(),
    sourceRef: text('source_ref').notNull(),
    line: integer('line'),
    outcome: text('outcome').$type<'created' | 'adjusted' | 'skipped'>().notNull(),
    code: text('code').$type<ImportIssueCode>(),
    taskKey: text('task_key'),
  },
  (table) => [
    primaryKey({
      name: 'import_report_rows_pkey',
      columns: [table.organizationId, table.importId, table.position],
    }),
    foreignKey({
      name: 'import_report_rows_import_fkey',
      columns: [table.organizationId, table.importId],
      foreignColumns: [imports.organizationId, imports.id],
    }).onDelete('cascade'),
    check(
      'import_report_rows_outcome_check',
      sql`${table.outcome} in ('created', 'adjusted', 'skipped')`,
    ),
    check(
      'import_report_rows_code_check',
      sql`(${table.code} is null) = (${table.outcome} = 'created') and (${table.taskKey} is null) = (${table.outcome} = 'skipped')`,
    ),
    organizationPolicy('import_report_rows_organization_isolation'),
  ],
);
