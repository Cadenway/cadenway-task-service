import type { PagePosition } from '../../../../models/page/page-position.model.js';

/** A verified caller and a validated page window for one list. */
export interface ListListDependenciesInput {
  // #region Properties
  /** Organization from the verified request. */
  readonly organizationId: string;

  /** Current organization member requesting the list. */
  readonly actorUserId: string;

  /** List whose tasks are displayed. */
  readonly listId: string;

  /** Last edge of the previous page, or null for the first page. */
  readonly after: PagePosition | null;

  /** Maximum number of returned edges. */
  readonly limit: number;
  // #endregion
}
