import { renderReport } from '../../../../../domain/policies/report/import-report.policy.js';
import type { ImportMembers } from '../../../../ports/outbound/members/imports/import-members.port.js';
import type { ImportsUnitOfWork } from '../../../../ports/outbound/transactions/imports/imports-unit-of-work.port.js';
import { refusingImports } from '../../../../services/imports/import-refusals.service.js';
import { ImportAccess } from '../../../../services/imports/import-access.service.js';
import { ImportLifecycle } from '../../../../services/imports/import-lifecycle.service.js';
import type { GetImportReportInput } from './get-import-report.input.js';
import type { GetImportReportOutput } from './get-import-report.output.js';

/**
 * Writes the report of a completed import (`getImportReportInternal`) from the rows kept at its
 * write, every `sourceRef` cell encoded as `renderReport` says.
 */
export class GetImportReport {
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
   * Writes the report.
   *
   * @throws {ImportRefusal} `organization-not-found` or `import-not-found`.
   * @throws {ImportRefusal} `report-unavailable` for an import not `completed`.
   */
  public async execute(input: GetImportReportInput): Promise<GetImportReportOutput> {
    await this.lifecycle.settleFirst(
      this.work,
      input.organizationId,
      input.actorUserId,
      input.importId,
    );
    return refusingImports(() =>
      this.work.run(async (store): Promise<GetImportReportOutput> => {
        await this.access.require(input.organizationId, input.actorUserId, false);
        const now = await store.clock.now();
        const current = await this.lifecycle.load(
          store,
          input.organizationId,
          input.actorUserId,
          input.importId,
          now,
          false,
        );
        current.requireReport();
        return renderReport(await store.imports.readReport(input.organizationId, input.importId));
      }),
    );
  }
  // #endregion
}
