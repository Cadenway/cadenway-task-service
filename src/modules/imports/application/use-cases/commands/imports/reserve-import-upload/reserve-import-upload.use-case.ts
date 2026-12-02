import {
  checkDeclaredFile,
  MAX_UNUSED_UPLOADS,
  UPLOAD_LAPSE_MS,
  UPLOAD_TRANSFER_MS,
} from '../../../../../domain/policies/mapping/import-upload.policy.js';
import { ImportRefusal } from '../../../../models/imports/import-refusal.model.js';
import type { ImportMembers } from '../../../../ports/outbound/members/imports/import-members.port.js';
import type { ImportsUnitOfWork } from '../../../../ports/outbound/transactions/imports/imports-unit-of-work.port.js';
import { refusingImports } from '../../../../services/imports/import-refusals.service.js';
import { ImportAccess } from '../../../../services/imports/import-access.service.js';
import type { ReserveImportUploadInput } from './reserve-import-upload.input.js';
import type { ReserveImportUploadOutput } from './reserve-import-upload.output.js';

/**
 * Reserves the upload of an import file (`reserveImportUploadInternal`): the person must be a
 * member other than a guest; the file must fit its source and 20 MiB; the person holds five unused
 * reservations at most, a reservation being unused until an import comes from it and lapsing one
 * hour after it was made. The transfer the gateway then has Storage sign expires five minutes
 * after the reservation. The count runs under a lock of the person, in one tenant transaction.
 */
export class ReserveImportUpload {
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
   * Reserves the upload.
   *
   * @throws {ImportRefusal} `organization-not-found`, `role-forbidden` or `upload-limit-reached`.
   * @throws {ImportRefusal} `file-too-large` or `file-type-unsupported`.
   */
  public async execute(input: ReserveImportUploadInput): Promise<ReserveImportUploadOutput> {
    return refusingImports(() =>
      this.work.run(async (store): Promise<ReserveImportUploadOutput> => {
        await this.access.require(input.organizationId, input.actorUserId, true);
        const fileName = checkDeclaredFile(input);
        await store.imports.lockActor(input.organizationId, input.actorUserId);
        const now = await store.clock.now();
        const unused = await store.imports.countUnusedUploads(
          input.organizationId,
          input.actorUserId,
          new Date(now.getTime() - UPLOAD_LAPSE_MS),
        );
        if (unused >= MAX_UNUSED_UPLOADS) {
          throw new ImportRefusal({ reason: 'upload-limit-reached' });
        }
        const upload = await store.imports.insertUpload({
          organizationId: input.organizationId,
          createdBy: input.actorUserId,
          source: input.source,
          fileName,
          contentType: input.contentType,
          sizeBytes: input.sizeBytes,
          createdAt: now,
          expiresAt: new Date(now.getTime() + UPLOAD_TRANSFER_MS),
          importId: null,
        });
        return {
          uploadId: upload.id,
          source: upload.source,
          fileName: upload.fileName,
          contentType: upload.contentType,
          sizeBytes: upload.sizeBytes,
          expiresAt: upload.expiresAt,
        };
      }),
    );
  }
  // #endregion
}
