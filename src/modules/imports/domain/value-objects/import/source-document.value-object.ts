import type { SourceColumn } from './source-column.value-object.js';
import type { SourceItem } from './source-item.value-object.js';
import type { SourceList } from './source-list.value-object.js';

/** A source file read into lists, items and, for `jira` and `csv`, columns. */
export interface SourceDocument {
  // #region Properties
  /** The lists, in creation order. */
  readonly lists: readonly SourceList[];

  /** Every item, skipped ones included, in source order. */
  readonly items: readonly SourceItem[];

  /** The columns of a `jira` or `csv` file in order; empty for `trello`. */
  readonly columns: readonly SourceColumn[];
  // #endregion
}
