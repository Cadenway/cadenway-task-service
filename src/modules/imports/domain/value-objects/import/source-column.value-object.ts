import type { ImportField } from './import-field.value-object.js';

/**
 * A column of a `jira` or `csv` file with the field it is read as (`ImportSourceColumn` of
 * `openapi/public/imports.yaml`).
 */
export interface SourceColumn {
  // #region Properties
  /** Zero-based position, 0 to 99. */
  readonly index: number;

  /** The header cell, trimmed, at most 255 characters. */
  readonly header: string;

  /** The field the column is read as, or `null` when it is ignored. */
  readonly field: ImportField | null;

  /** The first three non-empty cells, each cut to 100 characters. */
  readonly samples: readonly string[];
  // #endregion
}
