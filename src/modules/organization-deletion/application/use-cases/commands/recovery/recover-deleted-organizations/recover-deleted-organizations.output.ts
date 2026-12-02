/**
 * What a run of the recovery did: `unconfigured` read nothing (no origin or signing key for
 * organization-service); `recovered` read `pages` pages, recorded `recorded` new tombstones and, at
 * the end of a full scan, started again the intake of the `released` organizations whose stop
 * outlived its deletion (`OrganizationDeletion.releaseExpiredStop`).
 */
export type RecoverDeletedOrganizationsOutput =
  | { readonly outcome: 'unconfigured' }
  | {
      readonly outcome: 'recovered';
      readonly pages: number;
      readonly recorded: number;
      readonly released: readonly string[];
    };
