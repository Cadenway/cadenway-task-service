import type { ImportMapping } from '../../../../../domain/value-objects/import/import-mapping.value-object.js';

/** The start of one of the person's imports with its mapping. */
export interface StartImportInput {
  // #region Properties
  /** The verified tenant. */
  readonly organizationId: string;

  /** The verified person. */
  readonly actorUserId: string;

  /** The import. */
  readonly importId: string;

  /** The versions `If-Match` accepts, or `null` without the header. */
  readonly expectedVersions: readonly number[] | null;

  /** The status and member mapping, members omitted from the body as empty arrays. */
  readonly mapping: ImportMapping;
  // #endregion
}
