import type { ImportField } from './import-field.value-object.js';

/** A column read as a field (`ImportColumnMapping` of `openapi/public/imports.yaml`). */
export interface ColumnField {
  // #region Properties
  /** An `index` of `analysis.columns`. */
  readonly index: number;

  /** The field the column is read as. */
  readonly field: ImportField;
  // #endregion
}
