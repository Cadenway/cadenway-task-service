import { Import } from '../../../../../domain/aggregates/import/import.aggregate.js';
import type { ImportDraft } from '../../../../../domain/value-objects/import/import-draft.value-object.js';
import type { ImportUploadState } from '../../../../../domain/value-objects/import/import-upload-state.value-object.js';
import type { importUploads } from '../../schemas/imports/import-upload.schema.js';
import type { imports } from '../../schemas/imports/import.schema.js';

/** Restores an import from its row. */
export function toImport(row: typeof imports.$inferSelect): Import {
  return Import.restore({
    id: row.id,
    organizationId: row.organizationId,
    createdBy: row.createdBy,
    uploadId: row.uploadId,
    source: row.source,
    fileName: row.fileName,
    sizeBytes: row.sizeBytes,
    spaceId: row.spaceId,
    timeZone: row.timeZone,
    dateOrder: row.dateOrder,
    status: row.status,
    analysis: row.analysis,
    columnFields: row.columnFields,
    analysisGeneration: row.analysisGeneration,
    mapping: row.mapping,
    progress:
      row.progressDone === null || row.progressTotal === null
        ? null
        : { done: row.progressDone, total: row.progressTotal },
    result: row.result,
    failure: row.failure,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    phaseDeadline: row.phaseDeadline,
    readyDeadline: row.readyDeadline,
    endedAt: row.endedAt,
    version: row.version,
  });
}

/** The columns of an import, its id aside. */
export function toImportColumns(state: ImportDraft): Omit<typeof imports.$inferInsert, 'id'> {
  return {
    organizationId: state.organizationId,
    createdBy: state.createdBy,
    uploadId: state.uploadId,
    source: state.source,
    fileName: state.fileName,
    sizeBytes: state.sizeBytes,
    spaceId: state.spaceId,
    timeZone: state.timeZone,
    dateOrder: state.dateOrder,
    status: state.status,
    analysis: state.analysis,
    columnFields: state.columnFields,
    analysisGeneration: state.analysisGeneration,
    mapping: state.mapping,
    progressDone: state.progress?.done ?? null,
    progressTotal: state.progress?.total ?? null,
    result: state.result,
    failure: state.failure,
    createdAt: state.createdAt,
    updatedAt: state.updatedAt,
    phaseDeadline: state.phaseDeadline,
    readyDeadline: state.readyDeadline,
    endedAt: state.endedAt,
    version: state.version,
  };
}

/** Reads a reservation from its row. */
export function toImportUpload(row: typeof importUploads.$inferSelect): ImportUploadState {
  return { ...row };
}
