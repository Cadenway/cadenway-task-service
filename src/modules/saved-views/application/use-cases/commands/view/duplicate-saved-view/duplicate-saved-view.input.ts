import type { SavedViewWrite } from '../../../../models/view/saved-view-write.model.js';

/** The source view under its version condition, and the language of the copy suffix. */
export interface DuplicateSavedViewInput extends SavedViewWrite {
  // #region Properties
  /** BCP 47 tag of the language of the copy suffix, English without it (`SavedViewDuplicate`). */
  readonly language?: string | undefined;
  // #endregion
}
