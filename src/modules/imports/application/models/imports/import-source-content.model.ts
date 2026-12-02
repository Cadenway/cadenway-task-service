/**
 * What Storage answers for an import source: its bytes, or `missing` when it never arrived, no
 * longer matches its declaration or is unknown (`file-missing`).
 */
export type ImportSourceContent =
  { readonly kind: 'read'; readonly bytes: Uint8Array } | { readonly kind: 'missing' };
