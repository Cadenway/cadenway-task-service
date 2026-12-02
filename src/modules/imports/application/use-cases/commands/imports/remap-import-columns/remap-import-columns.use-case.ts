import {
  checkColumnMapping,
  sameColumnFields,
} from '../../../../../domain/policies/mapping/import-mapping.policy.js';
import { toImportView } from '../../../../mappers/imports/import-view.mapper.js';
import { ImportRefusal } from '../../../../models/imports/import-refusal.model.js';
import type { ImportMembers } from '../../../../ports/outbound/members/imports/import-members.port.js';
import type { ImportsUnitOfWork } from '../../../../ports/outbound/transactions/imports/imports-unit-of-work.port.js';
import { refusingImports } from '../../../../services/imports/import-refusals.service.js';
import { ImportAccess } from '../../../../services/imports/import-access.service.js';
import { ImportLifecycle } from '../../../../services/imports/import-lifecycle.service.js';
import type { RemapImportColumnsInput } from './remap-import-columns.input.js';
import type { RemapImportColumnsOutput } from './remap-import-columns.output.js';

/**
 * Sends a `ready` `jira` or `csv` import back to `analyzing` with other column fields
 * (`remapImportColumnsInternal`) and enqueues the analysis of the new generation in the same
 * transaction; fields equal to the current ones change nothing. The state is checked first
 * (`ImportStateError`), then `If-Match`, then the fields (`mapping-invalid`, a `trello` import
 * included).
 */
export class RemapImportColumns {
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
   * Records the fields and restarts the analysis.
   *
   * @throws {ImportRefusal} `organization-not-found`, `role-forbidden`, `import-not-found`,
   * `version-mismatch` or `mapping-invalid`.
   * @throws {ImportRefusal} `not-ready`, `already-started` or `ended`.
   */
  public async execute(input: RemapImportColumnsInput): Promise<RemapImportColumnsOutput> {
    await this.lifecycle.settleFirst(
      this.work,
      input.organizationId,
      input.actorUserId,
      input.importId,
    );
    return refusingImports(() =>
      this.work.run(async (store): Promise<RemapImportColumnsOutput> => {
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
        current.requireReady();
        const columns = current.snapshot.analysis?.columns ?? [];
        const issues = checkColumnMapping(current.snapshot.source, columns, input.columnMapping);
        if (issues.length > 0) throw new ImportRefusal({ reason: 'mapping-invalid', issues });
        if (sameColumnFields(columns, input.columnMapping)) return toImportView(current);
        const next = current.remapColumns(input.columnMapping, now);
        await this.lifecycle.persist(store, current, next);
        await store.jobs.enqueueAnalysis(
          input.organizationId,
          next.snapshot.id,
          next.snapshot.analysisGeneration,
        );
        return toImportView(next);
      }),
    );
  }
  // #endregion
}
