/**
 * The current deletion state of one organization as organization-service answers it to
 * `POST /internal/v1/organization-deletion-states/lookup` ("Reconciliation of the stops" of
 * `asyncapi/organization-service.yaml`), step 2 of the reconciliation of a stop:
 *
 * - `active`: no pending deletion; `deletionSequence` is that of the last cancellation, `0` before
 *   any transition;
 * - `pending-deletion`: a scheduled deletion, with the `deletionSequence` of its scheduling and its
 *   `deleteAt`;
 * - `deleted`: deleted for good, with the `deletionSequence` of the final deletion, `null` when the
 *   tombstone of organization-service predates it. It carries none of the final-deletion data.
 */
export type OrganizationDeletionLookup =
  | { readonly status: 'active'; readonly deletionSequence: number }
  | {
      readonly status: 'pending-deletion';
      readonly deletionSequence: number;
      readonly deleteAt: Date;
    }
  | { readonly status: 'deleted'; readonly deletionSequence: number | null };
