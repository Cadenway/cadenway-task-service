import type { ImportAnalysis } from '../../../domain/value-objects/import/import-analysis.value-object.js';
import type { ImportFailureCode } from '../../../domain/value-objects/import/import-failure-code.value-object.js';
import type { ImportLifecycleStatus } from '../../../domain/value-objects/import/import-lifecycle-status.value-object.js';
import type { ImportMapping } from '../../../domain/value-objects/import/import-mapping.value-object.js';
import type { ImportResult } from '../../../domain/value-objects/import/import-result.value-object.js';
import type { ImportSource } from '../../../domain/value-objects/import/import-source.value-object.js';

/** An import as the API shows it (`Import` of `openapi/public/imports.yaml`). */
export interface ImportView {
  // #region Properties
  /** UUIDv7 of the import. */
  readonly id: string;

  /** The tool the file comes from. */
  readonly source: ImportSource;

  /** The file name. */
  readonly fileName: string;

  /** The declared length of the file. */
  readonly sizeBytes: number;

  /** The space that receives the import. */
  readonly spaceId: string;

  /** The state. */
  readonly status: ImportLifecycleStatus;

  /** The analysis, from `ready` on. */
  readonly analysis: ImportAnalysis | null;

  /** The body of `start`, from `queued` on. */
  readonly mapping: ImportMapping | null;

  /** Tasks prepared during `queued` and `running`. */
  readonly progress: { readonly done: number; readonly total: number } | null;

  /** What a completed import wrote. */
  readonly result: ImportResult | null;

  /** Why a failed import failed. */
  readonly failure: { readonly code: ImportFailureCode } | null;

  /** Creation instant. */
  readonly createdAt: Date;

  /** Instant of the last change. */
  readonly updatedAt: Date;

  /** The deadline of the current state, or the end of readability once terminal. */
  readonly expiresAt: Date;

  /** Version, the ETag. */
  readonly version: number;
  // #endregion
}
