import type { ImportStatusKey } from './import-status-key.value-object.js';

/**
 * How the target space shows each status: its own name (`null` for the default French name) and
 * whether it no longer uses it ("Statuts" of `openapi/public/spaces.yaml`).
 */
export type ImportSpaceStatuses = Readonly<
  Record<ImportStatusKey, { readonly name: string | null; readonly hidden: boolean }>
>;
