import type { ColumnField } from '../../../../../domain/value-objects/import/column-field.value-object.js';

/** The fields of a column re-analysis of one of the person's imports. */
export interface RemapImportColumnsInput {
  // #region Properties
  /** The verified tenant. */
  readonly organizationId: string;

  /** The verified person. */
  readonly actorUserId: string;

  /** The import. */
  readonly importId: string;

  /** The versions `If-Match` accepts, or `null` without the header. */
  readonly expectedVersions: readonly number[] | null;

  /** The new fields of the columns. */
  readonly columnMapping: readonly ColumnField[];
  // #endregion
}
