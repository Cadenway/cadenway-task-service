import type { PagePosition } from '../../models/page/page-position.model.js';
import type { ListDependencyEdge } from './list-dependency-edge.projection.js';

/** A page of a list's live dependency edges in creation order. */
export interface ListDependencyPage {
  // #region Properties
  /** Edges whose two endpoints belong to the requested list. */
  readonly items: readonly ListDependencyEdge[];

  /** Last edge of this page when another page exists. */
  readonly next: PagePosition | null;
  // #endregion
}
