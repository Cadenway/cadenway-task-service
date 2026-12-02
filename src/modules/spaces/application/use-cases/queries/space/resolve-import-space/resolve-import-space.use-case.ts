import type { SpacesUnitOfWork } from '../../../../ports/outbound/transactions/space/spaces-unit-of-work.port.js';
import { AccessResolver } from '../../../../services/access/access-resolver.service.js';
import type { ResolveImportSpaceInput } from './resolve-import-space.input.js';
import type { ResolveImportSpaceOutput } from './resolve-import-space.output.js';

/**
 * Resolves the target space of an import (`openapi/public/imports.yaml`): whether the member sees
 * it, their role on it ("Access" of `openapi/public/spaces.yaml`), and its statuses, which the
 * analysis suggests from and the write transaction reads again. With `lock`, the space is held
 * `FOR SHARE` in the caller's tenant transaction, so a deletion either committed first (`unseen`)
 * or waits for the import's write.
 */
export class ResolveImportSpace {
  // #region Properties
  /** Decides the member's role on the space. */
  private readonly access = new AccessResolver();
  // #endregion

  // #region Constructor
  /** Joins the caller's tenant transaction. */
  public constructor(private readonly unitOfWork: SpacesUnitOfWork) {}
  // #endregion

  // #region Methods
  /** Reads the space, its statuses and the member's role on it. */
  public async execute(input: ResolveImportSpaceInput): Promise<ResolveImportSpaceOutput> {
    return this.unitOfWork.run(async (store): Promise<ResolveImportSpaceOutput> => {
      const space = input.lock
        ? await store.spaces.lockShared(input.organizationId, input.spaceId)
        : await store.spaces.find(input.organizationId, input.spaceId);
      if (space === null) return { outcome: 'unseen' };
      const viewer = { userId: input.viewerUserId, role: input.viewerRole };
      const access = await this.access.resolve(store.grants, viewer, space.snapshot, null);
      if (!access.seesSpace) return { outcome: 'unseen' };
      return { outcome: 'seen', role: access.spaceRole, statuses: space.snapshot.statuses };
    });
  }
  // #endregion
}
