import { Import } from '../../../../../domain/aggregates/import/import.aggregate.js';
import { UPLOAD_LAPSE_MS } from '../../../../../domain/policies/mapping/import-upload.policy.js';
import { toImportView } from '../../../../mappers/imports/import-view.mapper.js';
import { ImportRefusal } from '../../../../models/imports/import-refusal.model.js';
import type { ImportMembers } from '../../../../ports/outbound/members/imports/import-members.port.js';
import type { ImportSpaces } from '../../../../ports/outbound/spaces/imports/import-spaces.port.js';
import type { ImportsUnitOfWork } from '../../../../ports/outbound/transactions/imports/imports-unit-of-work.port.js';
import { refusingImports } from '../../../../services/imports/import-refusals.service.js';
import { ImportAccess } from '../../../../services/imports/import-access.service.js';
import { ImportLifecycle } from '../../../../services/imports/import-lifecycle.service.js';
import type { CreateImportInput } from './create-import.input.js';
import type { CreateImportOutput } from './create-import.output.js';

/**
 * Creates an import in `analyzing` (`createImportInternal`), in one tenant transaction that
 * consumes the reservation and enqueues the analysis job; nothing is written into the space. The
 * person must be a member other than a guest with `edit` on the space (`space-not-found` for one
 * they do not see, `role-insufficient` otherwise); the reservation must be their own, in this
 * organization, not lapsed (`upload-not-found`) and unused (`upload-used`); no other import of
 * theirs may be outside the terminal states once its deadlines are settled (`already-active`).
 * The reservations and the active import are read under a lock of the person.
 */
export class CreateImport {
  // #region Properties
  /** Checks the person in the membership copy. */
  private readonly access: ImportAccess;

  /** Settles and stores imports. */
  private readonly lifecycle = new ImportLifecycle();
  // #endregion

  // #region Constructor
  /** Binds the transaction, the membership copy and the spaces. */
  public constructor(
    private readonly work: ImportsUnitOfWork,
    members: ImportMembers,
    private readonly spaces: ImportSpaces,
  ) {
    this.access = new ImportAccess(members);
  }
  // #endregion

  // #region Methods
  /**
   * Creates the import.
   *
   * @throws {ImportRefusal} `organization-not-found`, `role-forbidden`, `space-not-found`,
   * `role-insufficient`, `upload-not-found`, `upload-used` or `already-active`.
   */
  public async execute(input: CreateImportInput): Promise<CreateImportOutput> {
    return refusingImports(() =>
      this.work.run(async (store): Promise<CreateImportOutput> => {
        const { organizationId, actorUserId } = input;
        const role = await this.access.require(organizationId, actorUserId, true);
        const space = await this.spaces.resolve(
          organizationId,
          { userId: actorUserId, role },
          input.spaceId,
          false,
        );
        if (space.outcome === 'unseen') throw new ImportRefusal({ reason: 'space-not-found' });
        if (space.role !== 'edit') {
          throw new ImportRefusal({ reason: 'role-insufficient', role: space.role });
        }
        await store.imports.lockActor(organizationId, actorUserId);
        const now = await store.clock.now();
        const upload = await store.imports.findUpload(organizationId, input.uploadId, true);
        if (
          upload?.createdBy !== actorUserId ||
          (upload.importId === null &&
            upload.createdAt.getTime() + UPLOAD_LAPSE_MS <= now.getTime())
        ) {
          throw new ImportRefusal({ reason: 'upload-not-found' });
        }
        if (upload.importId !== null) throw new ImportRefusal({ reason: 'upload-used' });
        for (const active of await store.imports.lockActive(organizationId, actorUserId)) {
          const settled = await this.lifecycle.settle(store, active, now);
          if (!settled.terminal) {
            throw new ImportRefusal({ reason: 'already-active', importId: settled.snapshot.id });
          }
        }
        const created = await store.imports.insert(
          Import.create(
            {
              organizationId,
              createdBy: actorUserId,
              uploadId: upload.id,
              source: upload.source,
              fileName: upload.fileName,
              sizeBytes: upload.sizeBytes,
              spaceId: input.spaceId,
              timeZone: input.timeZone,
              dateOrder: input.dateOrder,
            },
            now,
          ),
        );
        await store.imports.markUploadUsed(organizationId, upload.id, created.snapshot.id);
        await store.jobs.enqueueAnalysis(organizationId, created.snapshot.id, 1);
        return toImportView(created);
      }),
    );
  }
  // #endregion
}
