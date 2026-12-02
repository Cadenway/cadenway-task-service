/**
 * The tasks of an import, prepared by the imports module within the bounds of a task, to create in
 * its write transaction ("What is written" of `openapi/public/imports.yaml`).
 */
export interface CreateImportedTasksInput {
  // #region Properties
  /** The verified tenant. */
  readonly organizationId: string;

  /** The person who started the import, the creator of every task. */
  readonly actorUserId: string;

  /** The import, carried by each `task.created.v1`. */
  readonly importId: string;

  /** The target space, whose next keys the tasks take. */
  readonly spaceId: string;

  /** Which statuses the space uses, read in the same transaction under the space's lock. */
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
      { readonly hidden: boolean }
    >
  >;

  /** The tasks in key order, each parent before its subtasks. */
  readonly tasks: readonly {
    /** A list of the space created by the import. */
    readonly listId: string;

    /** Index of the parent among `tasks`, always lower; `null` for a top-level task. */
    readonly parentIndex: number | null;

    /** Name, trimmed, 1 to 300 characters. */
    readonly name: string;

    /** Description, 50,000 characters at most. */
    readonly description: string | null;

    /** A status the space uses. */
    readonly status:
      | 'triage'
      | 'backlog'
      | 'todo'
      | 'progress'
      | 'review'
      | 'testing'
      | 'waiting'
      | 'blocked'
      | 'done'
      | 'cancelled';

    /** The reason of a `cancelled` task, `null` otherwise. */
    readonly cancelReason: 'duplicate' | 'wontdo' | 'scope' | 'obsolete' | null;

    /** Priority. */
    readonly priority: 'urgente' | 'haute' | 'moyenne' | 'basse';

    /** Current members other than guests, held by the caller's transaction, 20 at most. */
    readonly assigneeIds: readonly string[];

    /** Labels, 20 at most, 1 to 32 characters each. */
    readonly labels: readonly string[];

    /** Due date `YYYY-MM-DD`. */
    readonly dueDate: string | null;

    /** Start date, on or before the due date. */
    readonly startDate: string | null;

    /** Estimate in whole minutes, 1 to 60,000. */
    readonly estimateMinutes: number | null;

    /** Initial checklist, 100 items of 300 characters at most, with their ticks. */
    readonly checklist: readonly { readonly text: string; readonly done: boolean }[];
  }[];
  // #endregion
}
