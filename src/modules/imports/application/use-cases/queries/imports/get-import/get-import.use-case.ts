import { toImportView } from '../../../../mappers/imports/import-view.mapper.js';
import type { ImportMembers } from '../../../../ports/outbound/members/imports/import-members.port.js';
import type { ImportsUnitOfWork } from '../../../../ports/outbound/transactions/imports/imports-unit-of-work.port.js';
import { refusingImports } from '../../../../services/imports/import-refusals.service.js';
import { ImportAccess } from '../../../../services/imports/import-access.service.js';
import { ImportLifecycle } from '../../../../services/imports/import-lifecycle.service.js';
import type { GetImportInput } from './get-import.input.js';
import type { GetImportOutput } from './get-import.output.js';

/**
 * Reads one of the person's imports (`getImportInternal`). The read settles a deadline already
 * passed and stores it, so an import shows `failed` (`timed-out`) or `expired` as soon as its
 * deadline passed, whether or not a job ran since.
 */
export class GetImport {
  // #region Properties
  /** Checks the person in the membership copy. */
  private readonly access: ImportAccess;

  /** Loads and settles imports. */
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
   * Reads the import.
   *
   * @throws {ImportRefusal} `organization-not-found` or `import-not-found`.
   */
  public async execute(input: GetImportInput): Promise<GetImportOutput> {
    return refusingImports(() =>
      this.work.run(async (store): Promise<GetImportOutput> => {
        await this.access.require(input.organizationId, input.actorUserId, false);
        const now = await store.clock.now();
        return toImportView(
          await this.lifecycle.load(
            store,
            input.organizationId,
            input.actorUserId,
            input.importId,
            now,
            false,
          ),
        );
      }),
    );
  }
  // #endregion
}
