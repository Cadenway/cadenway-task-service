import type { ResolveImportSpace } from '../../../../spaces/public/space/resolve-import-space.js';
import type { ImportSpace } from '../../../application/models/imports/import-space.model.js';
import type { ImportSpaces } from '../../../application/ports/outbound/spaces/imports/import-spaces.port.js';

/** `ImportSpaces` on `ResolveImportSpace` of the spaces module, in the caller's transaction. */
export class SpacesImportSpaces implements ImportSpaces {
  // #region Constructor
  /** Binds the public query of the spaces module. */
  public constructor(private readonly spaces: Pick<ResolveImportSpace, 'execute'>) {}
  // #endregion

  // #region Methods
  /** The member's view of the space. */
  public resolve(
    organizationId: string,
    viewer: { readonly userId: string; readonly role: 'owner' | 'admin' | 'member' | 'guest' },
    spaceId: string,
    lock: boolean,
  ): Promise<ImportSpace> {
    return this.spaces.execute({
      organizationId,
      viewerUserId: viewer.userId,
      viewerRole: viewer.role,
      spaceId,
      lock,
    });
  }
  // #endregion
}
