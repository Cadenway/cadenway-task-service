import {
  checkStartMapping,
  hiddenMappedStatuses,
  sameMapping,
} from '../../../../../domain/policies/mapping/import-mapping.policy.js';
import { toImportView } from '../../../../mappers/imports/import-view.mapper.js';
import { ImportRefusal } from '../../../../models/imports/import-refusal.model.js';
import type { ImportMembers } from '../../../../ports/outbound/members/imports/import-members.port.js';
import type { ImportSpaces } from '../../../../ports/outbound/spaces/imports/import-spaces.port.js';
import type { ImportsUnitOfWork } from '../../../../ports/outbound/transactions/imports/imports-unit-of-work.port.js';
import { refusingImports } from '../../../../services/imports/import-refusals.service.js';
import { ImportAccess } from '../../../../services/imports/import-access.service.js';
import { ImportLifecycle } from '../../../../services/imports/import-lifecycle.service.js';
import type { StartImportInput } from './start-import.input.js';
import type { StartImportOutput } from './start-import.output.js';

/**
 * Starts a `ready` import with its mapping (`startImportInternal`) and enqueues its run in the same
 * transaction. The same body again while `queued`, `running` or `completed` answers the import as
 * it is. Otherwise, in this order: the state (`ImportStateError`), `If-Match`, the values of the
 * mapping against the analysis (`mapping-invalid`), `edit` on the space (`role-insufficient`), the
 * mapped accounts, current members other than guests in the membership copy (`member-invalid`),
 * and no mapped status the space no longer uses (`status-hidden`).
 */
export class StartImport {
  // #region Properties
  /** Checks the person in the membership copy. */
  private readonly access: ImportAccess;

  /** Loads, settles and stores imports. */
  private readonly lifecycle = new ImportLifecycle();
  // #endregion

  // #region Constructor
  /** Binds the transaction, the membership copy and the spaces. */
  public constructor(
    private readonly work: ImportsUnitOfWork,
    private readonly members: ImportMembers,
    private readonly spaces: ImportSpaces,
  ) {
    this.access = new ImportAccess(members);
  }
  // #endregion

  // #region Methods
  /**
   * Queues the import.
   *
   * @throws {ImportRefusal} `organization-not-found`, `role-forbidden`, `import-not-found`,
   * `version-mismatch`, `mapping-invalid`, `role-insufficient`, `member-invalid` or
   * `status-hidden`.
   * @throws {ImportRefusal} `not-ready`, `already-started` or `ended`.
   */
  public async execute(input: StartImportInput): Promise<StartImportOutput> {
    await this.lifecycle.settleFirst(
      this.work,
      input.organizationId,
      input.actorUserId,
      input.importId,
    );
    return refusingImports(() =>
      this.work.run(async (store): Promise<StartImportOutput> => {
        const { organizationId, actorUserId } = input;
        const role = await this.access.require(organizationId, actorUserId, true);
        const now = await store.clock.now();
        const current = await this.lifecycle.load(
          store,
          organizationId,
          actorUserId,
          input.importId,
          now,
        );
        this.lifecycle.checkVersion(current, input.expectedVersions);
        const { status, mapping, analysis } = current.snapshot;
        if (
          (status === 'queued' || status === 'running' || status === 'completed') &&
          mapping !== null &&
          sameMapping(mapping, input.mapping)
        ) {
          return toImportView(current);
        }
        current.requireReady();
        if (analysis === null)
          throw new Error(`The ready import ${current.snapshot.id} has no analysis.`);
        const issues = checkStartMapping(analysis, input.mapping);
        if (issues.length > 0) throw new ImportRefusal({ reason: 'mapping-invalid', issues });
        const space = await this.spaces.resolve(
          organizationId,
          { userId: actorUserId, role },
          current.snapshot.spaceId,
          true,
        );
        if (space.outcome === 'unseen' || space.role !== 'edit') {
          throw new ImportRefusal({
            reason: 'role-insufficient',
            role: space.outcome === 'unseen' ? null : space.role,
          });
        }
        const accounts = [
          ...new Set(input.mapping.memberMapping.map((entry) => entry.userId.toLowerCase())),
        ];
        const roles = await this.members.rolesOf(organizationId, accounts);
        if (roles === null) throw new Error('The membership state cannot be read.');
        const invalid = accounts.filter((userId) => {
          const accountRole = roles.get(userId) ?? null;
          return accountRole === null || accountRole === 'guest';
        });
        if (invalid.length > 0)
          throw new ImportRefusal({ reason: 'member-invalid', userIds: invalid });
        const hidden = hiddenMappedStatuses(input.mapping, space.statuses);
        if (hidden.statuses.length > 0) {
          throw new ImportRefusal({ reason: 'status-hidden', ...hidden });
        }
        const next = current.start(input.mapping, analysis.taskCount + analysis.subtaskCount, now);
        await this.lifecycle.persist(store, current, next);
        await store.jobs.enqueueRun(organizationId, next.snapshot.id);
        return toImportView(next);
      }),
    );
  }
  // #endregion
}
