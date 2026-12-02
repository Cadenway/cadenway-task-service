/** The tasks an import created, in the order of the input. */
export interface CreateImportedTasksOutput {
  // #region Properties
  /** One entry per input task: its id, key and list. */
  readonly tasks: readonly {
    /** Id of the task. */
    readonly taskId: string;

    /** Its key, `PRO-4`. */
    readonly key: string;

    /** Its list. */
    readonly listId: string;
  }[];
  // #endregion
}
