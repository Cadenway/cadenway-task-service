import type { ImportStatusKey } from './import-status-key.value-object.js';

/** A distinct source status with the status proposed for it (`ImportSourceStatus`). */
export interface AnalysisStatus {
  // #region Properties
  /** The source value, trimmed, 1 to 255 characters. */
  readonly value: string;

  /** Tasks carrying it. */
  readonly taskCount: number;

  /** The status proposed from the name, never a hidden one, or `null`. */
  readonly suggestedStatus: ImportStatusKey | null;
  // #endregion
}
