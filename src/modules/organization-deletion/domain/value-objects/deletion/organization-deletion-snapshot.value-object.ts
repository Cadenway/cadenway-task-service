/**
 * What task-service applied of the deletion of one organization ("Ordering of the deletion events"
 * of `asyncapi/organization-service.yaml`).
 */
export interface OrganizationDeletionSnapshot {
  // #region Properties
  /** The organization, in lower case. */
  readonly organizationId: string;

  /** The highest `deletionSequence` applied to the state, `0` before any. */
  readonly appliedSequence: number;

  /** Whether the public intake forms of the organization refuse their applicants. */
  readonly intakeStopped: boolean;

  /**
   * The `deleteAt` of the scheduling that stopped the intake, while it is stopped and no tombstone is
   * recorded; `null` otherwise, and for a stop recorded before this was kept.
   */
  readonly stopDeleteAt: Date | null;

  /**
   * The terminal fence: whether a final deletion is known, from a deleted lookup answer or the
   * tombstone. Once set, every scheduling and cancellation is dropped whatever its sequence.
   */
  readonly finalDeletionObserved: boolean;

  /** The `deletionSequence` of the final deletion, when known; `null` otherwise. */
  readonly finalSequence: number | null;

  /** The tombstone: when the organization was deleted for good, `null` while it lives. */
  readonly deletedAt: Date | null;

  /** When the erasure of its data finished, `null` before. */
  readonly erasedAt: Date | null;
  // #endregion
}
