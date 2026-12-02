/**
 * What one batch of the erasure of an organization did: `erased` removed `rows` rows of `table`
 * (or its pending jobs, `table: 'jobs'`) in one committed tenant transaction; `none-left` found
 * nothing of the organization left in any tenant table.
 */
export type OrganizationErasureBatch =
  | { readonly outcome: 'none-left' }
  | { readonly outcome: 'erased'; readonly table: string; readonly rows: number };
