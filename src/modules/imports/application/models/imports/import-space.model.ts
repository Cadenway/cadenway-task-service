import type { ImportSpaceStatuses } from '../../../domain/value-objects/import/import-space-statuses.value-object.js';

/**
 * The target space as an import sees it: `unseen` when it does not exist, is deleted or the member
 * does not see it; otherwise the member's role and the space's statuses.
 */
export type ImportSpace =
  | { readonly outcome: 'unseen' }
  | {
      readonly outcome: 'seen';
      readonly role: 'edit' | 'comment' | 'view' | null;
      readonly statuses: ImportSpaceStatuses;
    };
