import { organizationPolicy } from '@cadenway/nest-common/database';
import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import type { ImportSource } from '../../../../../domain/value-objects/import/import-source.value-object.js';

/**
 * The upload reservations of import files (`reserveImportUploadInternal`): one row per
 * reservation, its id the identifier of the source object in Storage, `import_id` set by the import
 * created from it. The `(organization_id, created_by, created_at)` index counts a person's unused
 * reservations of the last hour. Forced row-level security on the organization.
 */
export const importUploads = pgTable(
  'import_uploads',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id')
      .notNull()
      .default(sql`uuidv7()`),
    createdBy: uuid('created_by').notNull(),
    source: text('source').$type<ImportSource>().notNull(),
    fileName: text('file_name').notNull(),
    contentType: text('content_type').$type<'application/json' | 'text/csv'>().notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, precision: 3 }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true, precision: 3 }).notNull(),
    importId: uuid('import_id'),
  },
  (table) => [
    primaryKey({ name: 'import_uploads_pkey', columns: [table.organizationId, table.id] }),
    check('import_uploads_source_check', sql`${table.source} in ('trello', 'jira', 'csv')`),
    check(
      'import_uploads_content_type_check',
      sql`${table.contentType} in ('application/json', 'text/csv')`,
    ),
    check('import_uploads_size_check', sql`${table.sizeBytes} between 1 and 20971520`),
    check('import_uploads_file_name_check', sql`char_length(${table.fileName}) between 5 and 255`),
    index('import_uploads_creator_index').on(
      table.organizationId,
      table.createdBy,
      table.createdAt,
    ),
    organizationPolicy('import_uploads_organization_isolation'),
  ],
);
