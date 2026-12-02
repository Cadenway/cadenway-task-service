import type { ImportSpace } from '../../../../models/imports/import-space.model.js';

/** The target space of an import, read through the spaces module in the caller's transaction. */
export interface ImportSpaces {
  // #region Methods
  /** The member's view of the space; with `lock`, held `FOR SHARE` until the commit. */
  resolve(
    organizationId: string,
    viewer: { readonly userId: string; readonly role: 'owner' | 'admin' | 'member' | 'guest' },
    spaceId: string,
    lock: boolean,
  ): Promise<ImportSpace>;
  // #endregion
}
