/** State of an import (`ImportStatus` of `openapi/public/imports.yaml`). */
export type ImportLifecycleStatus =
  'analyzing' | 'ready' | 'queued' | 'running' | 'completed' | 'failed' | 'cancelled' | 'expired';

/** The terminal states: nothing changes an import in one of them. */
export const TERMINAL_IMPORT_STATUSES: readonly ImportLifecycleStatus[] = Object.freeze([
  'completed',
  'failed',
  'cancelled',
  'expired',
]);
