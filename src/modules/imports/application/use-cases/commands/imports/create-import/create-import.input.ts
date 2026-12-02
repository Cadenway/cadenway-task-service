import type { ImportDateOrder } from '../../../../../domain/value-objects/import/import-date-order.value-object.js';

/** An import of an uploaded file into a space, for the verified person and organization. */
export interface CreateImportInput {
  // #region Properties
  /** The verified tenant. */
  readonly organizationId: string;

  /** The verified person. */
  readonly actorUserId: string;

  /** The person's reservation. */
  readonly uploadId: string;

  /** The space that receives the import. */
  readonly spaceId: string;

  /** A known IANA time zone. */
  readonly timeZone: string;

  /** How numeric dates are read. */
  readonly dateOrder: ImportDateOrder;
  // #endregion
}
