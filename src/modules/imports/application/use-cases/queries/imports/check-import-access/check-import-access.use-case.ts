import type { ImportMembers } from '../../../../ports/outbound/members/imports/import-members.port.js';
import type { ImportsUnitOfWork } from '../../../../ports/outbound/transactions/imports/imports-unit-of-work.port.js';
import { ImportAccess } from '../../../../services/imports/import-access.service.js';
import { refusingImports } from '../../../../services/imports/import-refusals.service.js';
import type { CheckImportAccessInput } from './check-import-access.input.js';

/**
 * Checks that the person may still import before the `Idempotency-Key` interceptor replays a
 * stored reservation or creation: a person who left, or became a guest, reads no stored answer.
 */
export class CheckImportAccess {
  // #region Properties
  /** Checks the person in the membership copy. */
  private readonly access: ImportAccess;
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
   * Checks the person.
   *
   * @throws {ImportRefusal} `organization-not-found` or `role-forbidden`.
   */
  public async execute(input: CheckImportAccessInput): Promise<void> {
    await refusingImports(() =>
      this.work.run(() => this.access.require(input.organizationId, input.actorUserId, true)),
    );
  }
  // #endregion
}
