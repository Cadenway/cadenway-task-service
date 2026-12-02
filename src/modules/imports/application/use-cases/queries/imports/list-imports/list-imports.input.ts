import type { ImportPagePosition } from '../../../../models/imports/import-page-position.model.js';

/** One page of the person's imports. */
export interface ListImportsInput {
  // #region Properties
  /** The verified tenant. */
  readonly organizationId: string;

  /** The verified person. */
  readonly actorUserId: string;

  /** Where the previous page ended, or `null` for the first page. */
  readonly after: ImportPagePosition | null;

  /** Page size, 1 to 100. */
  readonly limit: number;
  // #endregion
}
