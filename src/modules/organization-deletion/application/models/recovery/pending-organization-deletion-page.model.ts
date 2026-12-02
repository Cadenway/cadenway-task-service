/**
 * One page of `GET /internal/v1/pending-organization-deletions` of organization-service, reduced to
 * what task-service applies as a missed scheduling: the organization, in lower case, the
 * `deletionSequence` of the scheduling and its `deleteAt`. `nextCursor` is `null` on the last page,
 * the only end of the export.
 */
export interface PendingOrganizationDeletionPage {
  // #region Properties
  /** The pending deletions, by ascending organization. */
  readonly items: readonly {
    readonly organizationId: string;
    readonly deletionSequence: number;
    readonly deleteAt: Date;
  }[];

  /** The cursor of the next page, `null` at the end. */
  readonly nextCursor: string | null;
  // #endregion
}
