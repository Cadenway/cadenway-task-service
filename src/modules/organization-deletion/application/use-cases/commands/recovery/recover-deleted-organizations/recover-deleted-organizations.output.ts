/**
 * What a run of the recovery did: nothing without the origin and the signing key of
 * organization-service; otherwise the remote reads it made (tombstone and pending-deletion pages,
 * lookups), the tombstones it recorded, the organizations whose intake a lookup started again, those
 * the lookup answered `unknown` (an anomaly: their stop is kept), and whether a reconciliation read
 * failed, keeping every stop and the checkpoint for the next run.
 */
export type RecoverDeletedOrganizationsOutput =
  | { readonly outcome: 'unconfigured' }
  | {
      readonly outcome: 'recovered';
      readonly pages: number;
      readonly recorded: number;
      readonly released: readonly string[];
      readonly unknown: readonly string[];
      readonly reconciliationUnavailable: boolean;
    };
