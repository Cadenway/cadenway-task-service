import type { Import } from '../../../../../domain/aggregates/import/import.aggregate.js';
import type { ImportDraft } from '../../../../../domain/value-objects/import/import-draft.value-object.js';
import type { ImportUploadState } from '../../../../../domain/value-objects/import/import-upload-state.value-object.js';
import type { ReportEntry } from '../../../../../domain/value-objects/import/report-entry.value-object.js';
import type { ImportPagePosition } from '../../../../models/imports/import-page-position.model.js';

/**
 * The reservations, imports and reports of this module, bound to the tenant transaction of a unit
 * of work; every read and write names the organization.
 */
export interface ImportRepository {
  // #region Methods
  /**
   * Serializes the writes of one person in one organization until the transaction ends: the five
   * unused reservations and the one active import are counted under it.
   */
  lockActor(organizationId: string, userId: string): Promise<void>;

  /** Counts the person's reservations made since `since` that no import came from. */
  countUnusedUploads(organizationId: string, userId: string, since: Date): Promise<number>;

  /** Stores a reservation; PostgreSQL gives its id. */
  insertUpload(upload: Omit<ImportUploadState, 'id'>): Promise<ImportUploadState>;

  /** Reads a reservation, locked `FOR UPDATE` when asked. */
  findUpload(
    organizationId: string,
    uploadId: string,
    lock: boolean,
  ): Promise<ImportUploadState | null>;

  /** Records the import created from a reservation. */
  markUploadUsed(organizationId: string, uploadId: string, importId: string): Promise<void>;

  /** Stores a new import; PostgreSQL gives its id. */
  insert(draft: ImportDraft): Promise<Import>;

  /** Reads an import, locked `FOR UPDATE` when asked. */
  find(organizationId: string, importId: string, lock: boolean): Promise<Import | null>;

  /**
   * Locks, `FOR UPDATE SKIP LOCKED`, up to `limit` imports of every organization whose deadline
   * passed before `now`: an analysis or a run past its phase deadline, a `ready` import past its
   * ready deadline. Only a system transaction sees every organization.
   */
  lockOverdue(now: Date, limit: number): Promise<readonly Import[]>;

  /** Reads the person's imports that are not terminal, newest first, locked `FOR UPDATE`. */
  lockActive(organizationId: string, userId: string): Promise<readonly Import[]>;

  /**
   * Writes the next version of an import read in this transaction.
   *
   * @throws {Error} When the stored version is no longer `before`'s, which the lock prevents.
   */
  save(before: Import, after: Import): Promise<void>;

  /**
   * Reads one page of the person's imports, newest first by `(createdAt, id)`, those ended before
   * `readableSince` left out.
   */
  page(
    organizationId: string,
    userId: string,
    after: ImportPagePosition | null,
    limit: number,
    readableSince: Date,
  ): Promise<readonly Import[]>;

  /** Stores the rows of the report of an import, in order. */
  insertReport(
    organizationId: string,
    importId: string,
    entries: readonly ReportEntry[],
  ): Promise<void>;

  /** Reads the rows of the report of an import, in order. */
  readReport(organizationId: string, importId: string): Promise<readonly ReportEntry[]>;
  // #endregion
}
