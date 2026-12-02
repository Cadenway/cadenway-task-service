import type { CsvRow } from './csv-row.value-object.js';

/**
 * What splitting a CSV text gives: its records, the header first, or why the import fails:
 * `file-unreadable` for a quote never closed, `task-limit-exceeded` for more records than an
 * import may hold, counted as they are read.
 */
export type CsvReading =
  | { readonly kind: 'read'; readonly rows: readonly CsvRow[] }
  | { readonly kind: 'failed'; readonly failure: 'file-unreadable' | 'task-limit-exceeded' };
