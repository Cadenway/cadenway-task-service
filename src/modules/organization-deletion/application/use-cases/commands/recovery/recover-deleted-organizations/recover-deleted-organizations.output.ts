/**
 * What a run of the recovery did: `unconfigured` read nothing (no origin or signing key for
 * organization-service); `recovered` read `pages` pages and recorded `recorded` new tombstones.
 */
export type RecoverDeletedOrganizationsOutput =
  | { readonly outcome: 'unconfigured' }
  | { readonly outcome: 'recovered'; readonly pages: number; readonly recorded: number };
