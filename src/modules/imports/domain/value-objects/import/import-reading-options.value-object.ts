import type { ColumnField } from './column-field.value-object.js';
import type { ImportDateOrder } from './import-date-order.value-object.js';
import type { ImportSource } from './import-source.value-object.js';

/** What reading a source file needs besides its bytes. */
export interface ImportReadingOptions {
  // #region Properties
  /** The tool the file comes from. */
  readonly source: ImportSource;

  /** The name of the uploaded file, which names the list of a CSV without a `list` column. */
  readonly fileName: string;

  /** IANA time zone that turns source instants into calendar dates. */
  readonly timeZone: string;

  /** How numeric dates are read. */
  readonly dateOrder: ImportDateOrder;

  /** The fields set by a column re-analysis, or `null` to recognize them from the headers. */
  readonly columnFields: readonly ColumnField[] | null;
  // #endregion
}
