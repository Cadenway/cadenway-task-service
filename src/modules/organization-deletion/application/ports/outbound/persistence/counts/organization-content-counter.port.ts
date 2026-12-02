import type { OrganizationContentCounts } from '../../../../models/counts/organization-content-counts.model.js';

/** Counts what the deletion of an organization removes, in one read-only tenant snapshot. */
export interface OrganizationContentCounter {
  // #region Methods
  /**
   * Opens a read-only, repeatable-read tenant transaction for the organization of the context and
   * runs `work` in it with the count, so the membership read and the two counts see one snapshot.
   */
  read<TResult>(
    work: (count: () => Promise<OrganizationContentCounts>) => Promise<TResult>,
  ): Promise<TResult>;
  // #endregion
}
