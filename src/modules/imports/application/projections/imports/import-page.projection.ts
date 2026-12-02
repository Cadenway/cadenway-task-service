import type { ImportPagePosition } from '../../models/imports/import-page-position.model.js';
import type { ImportView } from './import-view.projection.js';

/** One page of the person's imports, newest first, and where the next one starts. */
export interface ImportPage {
  // #region Properties
  /** The imports of the page. */
  readonly items: readonly ImportView[];

  /** The position after the last item, or `null` on the last page. */
  readonly next: ImportPagePosition | null;
  // #endregion
}
