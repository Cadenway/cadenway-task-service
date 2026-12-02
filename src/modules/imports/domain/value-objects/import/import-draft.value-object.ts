import type { ImportState } from './import-state.value-object.js';

/** A new import before PostgreSQL gives it its id. */
export type ImportDraft = Omit<ImportState, 'id'>;
