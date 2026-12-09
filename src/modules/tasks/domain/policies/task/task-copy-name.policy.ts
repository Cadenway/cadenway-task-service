import { MAX_NAME_LENGTH } from '../../value-objects/task/task-limits.value-object.js';

/** English suffix of a duplicated task (`POST /v1/tasks/{taskKey}/duplicate`). */
export const TASK_COPY_SUFFIX = ' (copy)';

/**
 * The name of a task copy: the source clipped by Unicode code points so that the name with
 * `suffix` keeps the task name bound (`POST /v1/tasks/{taskKey}/duplicate`).
 */
export function copiedTaskName(source: string, suffix: string): string {
  return (
    Array.from(source)
      .slice(0, MAX_NAME_LENGTH - Array.from(suffix).length)
      .join('') + suffix
  );
}
