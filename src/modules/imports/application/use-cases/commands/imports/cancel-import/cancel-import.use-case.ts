import { toImportView } from '../../../../mappers/imports/import-view.mapper.js';
import type { ImportMembers } from '../../../../ports/outbound/members/imports/import-members.port.js';
import type { ImportsUnitOfWork } from '../../../../ports/outbound/transactions/imports/imports-unit-of-work.port.js';
import { refusingImports } from '../../../../services/imports/import-refusals.service.js';
import { ImportAccess } from '../../../../services/imports/import-access.service.js';
import { ImportLifecycle } from '../../../../services/imports/import-lifecycle.service.js';
import type { CancelImportInput } from './cancel-import.input.js';
import type { CancelImportOutput } from './cancel-import.output.js';

/**
 * Cancels an import before its write begins (`cancelImportInternal`) and enqueues the deletion of
 * its file in the same transaction. The write of a run holds the import's row lock from its first
 * statement to its commit, so a cancellation either commits before it, and the run stops without
 * writing, or waits and finds the import `completed` or `failed` (`not-cancellable`). A cancelled
 * import answers as it is.
 */
export class CancelImport {
  // #region Properties
  /** Checks the person in the membership copy. */
  private readonly access: ImportAccess;

  /** Loads, settles and stores imports. */
  private readonly lifecycle = new ImportLifecycle();
  // #endregion

  // #region Constructor
  /** Binds the transaction and the membership copy. */
  public constructor(
    private readonly work: ImportsUnitOfWork,
    members: ImportMembers,
  ) {
    this.access = new ImportAccess(members);
  }
  // #endregion

  // #region Methods
  /**
   * Cancels the import.
   *
   * @throws {ImportRefusal} `organization-not-found`, `role-forbidden`, `import-not-found` or
   * `version-mismatch`.
   * @throws {ImportRefusal} `not-cancellable`.
   */
  public async execute(input: CancelImportInput): Promise<CancelImportOutput> {
    await this.lifecycle.settleFirst(
      this.work,
      input.organizationId,
      input.actorUserId,
      input.importId,
    );
    return refusingImports(() =>
      this.work.run(async (store): Promise<CancelImportOutput> => {
        await this.access.require(input.organizationId, input.actorUserId, true);
        const now = await store.clock.now();
        const current = await this.lifecycle.load(
          store,
          input.organizationId,
          input.actorUserId,
          input.importId,
          now,
        );
        this.lifecycle.checkVersion(current, input.expectedVersions);
        const next = current.cancel(now);
        await this.lifecycle.persist(store, current, next);
        return toImportView(next);
      }),
    );
  }
  // #endregion
}
