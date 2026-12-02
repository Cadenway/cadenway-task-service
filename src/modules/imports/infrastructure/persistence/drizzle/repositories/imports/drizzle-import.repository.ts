import type { DatabaseSchema, TransactionDatabase } from '@cadenway/nest-common/database';
import { and, asc, count, desc, eq, gt, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm';

import type { ImportPagePosition } from '../../../../../application/models/imports/import-page-position.model.js';
import type { ImportRepository } from '../../../../../application/ports/outbound/persistence/imports/import-repository.port.js';
import type { Import } from '../../../../../domain/aggregates/import/import.aggregate.js';
import type { ImportDraft } from '../../../../../domain/value-objects/import/import-draft.value-object.js';
import type { ImportUploadState } from '../../../../../domain/value-objects/import/import-upload-state.value-object.js';
import type { ReportEntry } from '../../../../../domain/value-objects/import/report-entry.value-object.js';
import {
  toImport,
  toImportColumns,
  toImportUpload,
} from '../../mappers/imports/import-row.mapper.js';
import { importReportRows } from '../../schemas/imports/import-report-row.schema.js';
import { importUploads } from '../../schemas/imports/import-upload.schema.js';
import { imports } from '../../schemas/imports/import.schema.js';

/** Report rows per insert statement: eight parameters each. */
const REPORT_BATCH: number = 2_000;

/** The states outside the terminal ones. */
const ACTIVE: readonly string[] = ['analyzing', 'ready', 'queued', 'running'];

/**
 * `ImportRepository` on `import_uploads`, `imports` and `import_report_rows`, in the caller's
 * tenant transaction; every statement filters on the organization besides row-level security.
 */
export class DrizzleImportRepository implements ImportRepository {
  // #region Constructor
  /** Binds the repository to the transaction. */
  public constructor(private readonly db: TransactionDatabase<DatabaseSchema>) {}
  // #endregion

  // #region Methods
  /** Takes a transaction advisory lock on the person in the organization. */
  public async lockActor(organizationId: string, userId: string): Promise<void> {
    await this.db.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`task-imports:${organizationId}:${userId}`}, 0))`,
    );
  }

  /** Counts the unused reservations made since the instant. */
  public async countUnusedUploads(
    organizationId: string,
    userId: string,
    since: Date,
  ): Promise<number> {
    const [row] = await this.db
      .select({ value: count() })
      .from(importUploads)
      .where(
        and(
          eq(importUploads.organizationId, organizationId),
          eq(importUploads.createdBy, userId),
          gt(importUploads.createdAt, since),
          isNull(importUploads.importId),
        ),
      );
    return row?.value ?? 0;
  }

  /** Inserts a reservation. */
  public async insertUpload(upload: Omit<ImportUploadState, 'id'>): Promise<ImportUploadState> {
    const [row] = await this.db.insert(importUploads).values(upload).returning();
    if (row === undefined) throw new Error('The import upload insert returned no row.');
    return toImportUpload(row);
  }

  /** Reads a reservation. */
  public async findUpload(
    organizationId: string,
    uploadId: string,
    lock: boolean,
  ): Promise<ImportUploadState | null> {
    const query = this.db
      .select()
      .from(importUploads)
      .where(and(eq(importUploads.organizationId, organizationId), eq(importUploads.id, uploadId)))
      .limit(1);
    const [row] = lock ? await query.for('update') : await query;
    return row === undefined ? null : toImportUpload(row);
  }

  /** Records the import of a reservation. */
  public async markUploadUsed(
    organizationId: string,
    uploadId: string,
    importId: string,
  ): Promise<void> {
    await this.db
      .update(importUploads)
      .set({ importId })
      .where(and(eq(importUploads.organizationId, organizationId), eq(importUploads.id, uploadId)));
  }

  /** Inserts an import. */
  public async insert(draft: ImportDraft): Promise<Import> {
    const [row] = await this.db.insert(imports).values(toImportColumns(draft)).returning();
    if (row === undefined) throw new Error('The import insert returned no row.');
    return toImport(row);
  }

  /** Reads an import. */
  public async find(
    organizationId: string,
    importId: string,
    lock: boolean,
  ): Promise<Import | null> {
    const query = this.db
      .select()
      .from(imports)
      .where(and(eq(imports.organizationId, organizationId), eq(imports.id, importId)))
      .limit(1);
    const [row] = lock ? await query.for('update') : await query;
    return row === undefined ? null : toImport(row);
  }

  /** Locks the imports of every organization the transaction sees whose deadline passed. */
  public async lockOverdue(now: Date, limit: number): Promise<readonly Import[]> {
    const rows = await this.db
      .select()
      .from(imports)
      .where(
        or(
          and(
            inArray(imports.status, ['analyzing', 'queued', 'running']),
            lte(imports.phaseDeadline, now),
          ),
          and(eq(imports.status, 'ready'), lte(imports.readyDeadline, now)),
        ),
      )
      .orderBy(asc(imports.phaseDeadline))
      .limit(limit)
      .for('update', { skipLocked: true });
    return rows.map(toImport);
  }

  /** Reads and locks the person's imports outside the terminal states. */
  public async lockActive(organizationId: string, userId: string): Promise<readonly Import[]> {
    const rows = await this.db
      .select()
      .from(imports)
      .where(
        and(
          eq(imports.organizationId, organizationId),
          eq(imports.createdBy, userId),
          inArray(imports.status, [...ACTIVE] as (typeof imports.$inferSelect.status)[]),
        ),
      )
      .orderBy(desc(imports.createdAt), desc(imports.id))
      .for('update');
    return rows.map(toImport);
  }

  /** Writes the next version, guarded by the version read. */
  public async save(before: Import, after: Import): Promise<void> {
    const { id, organizationId, ...columns } = {
      ...toImportColumns(after.snapshot),
      id: after.snapshot.id,
    };
    const updated = await this.db
      .update(imports)
      .set(columns)
      .where(
        and(
          eq(imports.organizationId, organizationId),
          eq(imports.id, id),
          eq(imports.version, before.snapshot.version),
        ),
      )
      .returning({ id: imports.id });
    if (updated.length !== 1) {
      throw new Error(
        `The import ${id} is no longer at version ${String(before.snapshot.version)}.`,
      );
    }
  }

  /** Reads one page, newest first, those ended before `readableSince` left out. */
  public async page(
    organizationId: string,
    userId: string,
    after: ImportPagePosition | null,
    limit: number,
    readableSince: Date,
  ): Promise<readonly Import[]> {
    const rows = await this.db
      .select()
      .from(imports)
      .where(
        and(
          eq(imports.organizationId, organizationId),
          eq(imports.createdBy, userId),
          or(isNull(imports.endedAt), gt(imports.endedAt, readableSince)),
          after === null
            ? undefined
            : or(
                lt(imports.createdAt, after.createdAt),
                and(eq(imports.createdAt, after.createdAt), lt(imports.id, after.id)),
              ),
        ),
      )
      .orderBy(desc(imports.createdAt), desc(imports.id))
      .limit(limit);
    return rows.map(toImport);
  }

  /** Inserts the report rows in order. */
  public async insertReport(
    organizationId: string,
    importId: string,
    entries: readonly ReportEntry[],
  ): Promise<void> {
    for (let start = 0; start < entries.length; start += REPORT_BATCH) {
      await this.db.insert(importReportRows).values(
        entries.slice(start, start + REPORT_BATCH).map((entry, offset) => ({
          organizationId,
          importId,
          position: start + offset,
          sourceRef: entry.sourceRef,
          line: entry.line,
          outcome: entry.outcome,
          code: entry.code,
          taskKey: entry.taskKey,
        })),
      );
    }
  }

  /** Reads the report rows in order. */
  public async readReport(
    organizationId: string,
    importId: string,
  ): Promise<readonly ReportEntry[]> {
    const rows = await this.db
      .select({
        sourceRef: importReportRows.sourceRef,
        line: importReportRows.line,
        outcome: importReportRows.outcome,
        code: importReportRows.code,
        taskKey: importReportRows.taskKey,
      })
      .from(importReportRows)
      .where(
        and(
          eq(importReportRows.organizationId, organizationId),
          eq(importReportRows.importId, importId),
        ),
      )
      .orderBy(asc(importReportRows.position));
    return rows;
  }
  // #endregion
}
