import { organizationPolicy } from '@cadenway/nest-common/database';
import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import type { ColumnField } from '../../../../../domain/value-objects/import/column-field.value-object.js';
import type { ImportAnalysis } from '../../../../../domain/value-objects/import/import-analysis.value-object.js';
import type { ImportDateOrder } from '../../../../../domain/value-objects/import/import-date-order.value-object.js';
import type { ImportFailureCode } from '../../../../../domain/value-objects/import/import-failure-code.value-object.js';
import type { ImportLifecycleStatus } from '../../../../../domain/value-objects/import/import-lifecycle-status.value-object.js';
import type { ImportMapping } from '../../../../../domain/value-objects/import/import-mapping.value-object.js';
import type { ImportResult } from '../../../../../domain/value-objects/import/import-result.value-object.js';
import type { ImportSource } from '../../../../../domain/value-objects/import/import-source.value-object.js';

/**
 * The imports (`Import` of `openapi/public/imports.yaml`): the analysis, the column fields, the
 * mapping and the result as JSON documents of the contract's shapes, the deadlines of the
 * lifecycle, and the version. `imports_active_index` keeps one import per person outside the
 * terminal states, `imports_upload_index` one import per reservation, and `imports_page_index`
 * serves the pages newest first; the two deadline indexes serve the reconciliation, across
 * organizations, of the imports no request or job settled. Forced row-level security on the organization.
 */
export const imports = pgTable(
  'imports',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id')
      .notNull()
      .default(sql`uuidv7()`),
    createdBy: uuid('created_by').notNull(),
    uploadId: uuid('upload_id').notNull(),
    source: text('source').$type<ImportSource>().notNull(),
    fileName: text('file_name').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    spaceId: uuid('space_id').notNull(),
    timeZone: text('time_zone').notNull(),
    dateOrder: text('date_order').$type<ImportDateOrder>().notNull(),
    status: text('status').$type<ImportLifecycleStatus>().notNull(),
    analysis: jsonb('analysis').$type<ImportAnalysis>(),
    columnFields: jsonb('column_fields').$type<readonly ColumnField[]>(),
    analysisGeneration: integer('analysis_generation').notNull().default(1),
    mapping: jsonb('mapping').$type<ImportMapping>(),
    progressDone: integer('progress_done'),
    progressTotal: integer('progress_total'),
    result: jsonb('result').$type<ImportResult>(),
    failure: text('failure').$type<ImportFailureCode>(),
    createdAt: timestamp('created_at', { withTimezone: true, precision: 3 }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, precision: 3 }).notNull().defaultNow(),
    phaseDeadline: timestamp('phase_deadline', { withTimezone: true, precision: 3 }).notNull(),
    readyDeadline: timestamp('ready_deadline', { withTimezone: true, precision: 3 }),
    endedAt: timestamp('ended_at', { withTimezone: true, precision: 3 }),
    version: integer('version').notNull().default(1),
  },
  (table) => [
    primaryKey({ name: 'imports_pkey', columns: [table.organizationId, table.id] }),
    check('imports_source_check', sql`${table.source} in ('trello', 'jira', 'csv')`),
    check('imports_date_order_check', sql`${table.dateOrder} in ('day-first', 'month-first')`),
    check(
      'imports_status_check',
      sql`${table.status} in ('analyzing', 'ready', 'queued', 'running', 'completed', 'failed', 'cancelled', 'expired')`,
    ),
    check(
      'imports_ended_check',
      sql`(${table.endedAt} is null) = (${table.status} in ('analyzing', 'ready', 'queued', 'running'))`,
    ),
    check(
      'imports_progress_check',
      sql`(${table.progressDone} is null) = (${table.progressTotal} is null) and (${table.progressDone} is null or ${table.progressDone} between 0 and ${table.progressTotal})`,
    ),
    check('imports_version_check', sql`${table.version} >= 1 and ${table.analysisGeneration} >= 1`),
    uniqueIndex('imports_upload_index').on(table.organizationId, table.uploadId),
    uniqueIndex('imports_active_index')
      .on(table.organizationId, table.createdBy)
      .where(sql`${table.status} in ('analyzing', 'ready', 'queued', 'running')`),
    index('imports_page_index').on(
      table.organizationId,
      table.createdBy,
      table.createdAt.desc(),
      table.id.desc(),
    ),
    index('imports_phase_deadline_index')
      .on(table.phaseDeadline)
      .where(sql`${table.status} in ('analyzing', 'queued', 'running')`),
    index('imports_ready_deadline_index')
      .on(table.readyDeadline)
      .where(sql`${table.status} = 'ready'`),
    organizationPolicy('imports_organization_isolation'),
  ],
);
