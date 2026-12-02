import type { ColumnField } from './column-field.value-object.js';
import type { ImportAnalysis } from './import-analysis.value-object.js';
import type { ImportDateOrder } from './import-date-order.value-object.js';
import type { ImportFailureCode } from './import-failure-code.value-object.js';
import type { ImportLifecycleStatus } from './import-lifecycle-status.value-object.js';
import type { ImportMapping } from './import-mapping.value-object.js';
import type { ImportResult } from './import-result.value-object.js';
import type { ImportSource } from './import-source.value-object.js';

/** The stored state of an import (`Import` of `openapi/public/imports.yaml` and its bookkeeping). */
export interface ImportState {
  // #region Properties
  /** UUIDv7 of the import. */
  readonly id: string;

  /** Organization of the import. */
  readonly organizationId: string;

  /** The person who created it, the only one who reads, starts or cancels it. */
  readonly createdBy: string;

  /** The reservation the file was uploaded under, which names it in Storage. */
  readonly uploadId: string;

  /** The tool the file comes from. */
  readonly source: ImportSource;

  /** The file name, trimmed. */
  readonly fileName: string;

  /** The declared length of the file in bytes. */
  readonly sizeBytes: number;

  /** The space that receives the import. */
  readonly spaceId: string;

  /** IANA time zone of the person. */
  readonly timeZone: string;

  /** How numeric dates are read. */
  readonly dateOrder: ImportDateOrder;

  /** The state. */
  readonly status: ImportLifecycleStatus;

  /** The analysis, from `ready` on; `null` while analyzing or after a failed analysis. */
  readonly analysis: ImportAnalysis | null;

  /** The fields of the last column re-analysis; `null` for those recognized from the headers. */
  readonly columnFields: readonly ColumnField[] | null;

  /** Number of the current analysis, so a late job of an earlier one changes nothing. */
  readonly analysisGeneration: number;

  /** The body of `start`, from `queued` on. */
  readonly mapping: ImportMapping | null;

  /** Tasks prepared during `queued` and `running`; `null` otherwise. */
  readonly progress: { readonly done: number; readonly total: number } | null;

  /** What a completed import wrote. */
  readonly result: ImportResult | null;

  /** Why a failed import failed. */
  readonly failure: ImportFailureCode | null;

  /** Creation instant. */
  readonly createdAt: Date;

  /** Instant of the last change. */
  readonly updatedAt: Date;

  /** End of the current analysis or run, 10 minutes after it started. */
  readonly phaseDeadline: Date;

  /** When a `ready` import expires unstarted, 24 hours after its first analysis; else `null`. */
  readonly readyDeadline: Date | null;

  /** When the import reached a terminal state; `null` before. */
  readonly endedAt: Date | null;

  /** Version, incremented by every change of state. */
  readonly version: number;
  // #endregion
}
