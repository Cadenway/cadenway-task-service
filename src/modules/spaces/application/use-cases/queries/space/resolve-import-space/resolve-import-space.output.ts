/**
 * What an import needs of its target space: `unseen` for a space that does not exist, is deleted
 * or that the member does not see; otherwise the member's role on it (`null` for a space seen only
 * through some of its lists) and how the space shows each status.
 */
export type ResolveImportSpaceOutput =
  | { readonly outcome: 'unseen' }
  | {
      readonly outcome: 'seen';
      readonly role: 'edit' | 'comment' | 'view' | null;
      readonly statuses: Readonly<
        Record<
          | 'triage'
          | 'backlog'
          | 'todo'
          | 'progress'
          | 'review'
          | 'testing'
          | 'waiting'
          | 'blocked'
          | 'done'
          | 'cancelled',
          { readonly name: string | null; readonly hidden: boolean }
        >
      >;
    };
