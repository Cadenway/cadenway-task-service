import type { Import } from '../../../domain/aggregates/import/import.aggregate.js';
import type { ImportView } from '../../projections/imports/import-view.projection.js';

/** The view of an import: its state without the bookkeeping of the module. */
export function toImportView(entry: Import): ImportView {
  const state = entry.snapshot;
  return {
    id: state.id,
    source: state.source,
    fileName: state.fileName,
    sizeBytes: state.sizeBytes,
    spaceId: state.spaceId,
    status: state.status,
    analysis: state.analysis,
    mapping: state.mapping,
    progress: state.progress,
    result: state.result,
    failure: state.failure === null ? null : { code: state.failure },
    createdAt: state.createdAt,
    updatedAt: state.updatedAt,
    expiresAt: entry.expiresAt,
    version: state.version,
  };
}
