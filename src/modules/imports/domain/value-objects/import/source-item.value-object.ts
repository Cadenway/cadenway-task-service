import type { ImportSkipCode } from './import-skip-code.value-object.js';
import type { ReadCell } from './read-cell.value-object.js';
import type { SourceChecklistItem } from './source-checklist-item.value-object.js';
import type { SourceComment } from './source-comment.value-object.js';
import type { SourcePerson } from './source-person.value-object.js';

/**
 * One item of the source, a Trello card or a row of a `jira` or `csv` file, read but not yet
 * bounded to the limits of a task: the plan of the run adjusts it and reports each adjustment.
 */
export interface SourceItem {
  // #region Properties
  /** The `sourceRef` of the report: card short link, Jira issue key or CSV reference. */
  readonly sourceRef: string;

  /** One-based line of the row in a `jira` or `csv` file; `null` for `trello`. */
  readonly line: number | null;

  /** `sourceRef` of the list of the document the item belongs to. */
  readonly listRef: string;

  /** The item's own identifier, which the parent links of other rows name. */
  readonly sourceId: string | null;

  /** The identifier of the parent row, which makes the item a subtask. */
  readonly parentSourceId: string | null;

  /** The name as found, possibly blank. */
  readonly name: string;

  /** The description as found; `null` when empty. */
  readonly description: string | null;

  /** The source status (Trello list, Jira status, CSV cell), trimmed and bounded; or `null`. */
  readonly status: string | null;

  /** The Jira status category, or `null`. */
  readonly statusCategory: string | null;

  /** The Jira resolution, or `null`. */
  readonly resolution: string | null;

  /** The source priority, trimmed, or `null`. */
  readonly priority: string | null;

  /** The assigned people, in source order, distinct by `value`. */
  readonly assignees: readonly SourcePerson[];

  /** The labels as found, trimmed, non-empty. */
  readonly labels: readonly string[];

  /** The due date `YYYY-MM-DD`. */
  readonly dueDate: ReadCell<string>;

  /** The start date `YYYY-MM-DD`. */
  readonly startDate: ReadCell<string>;

  /** The estimate in whole minutes. */
  readonly estimateMinutes: ReadCell<number>;

  /** The checklist items, every checklist of the card in order. */
  readonly checklist: readonly SourceChecklistItem[];

  /** The comments, oldest first, those the import still had room for. */
  readonly comments: readonly SourceComment[];

  /** Comments of the item left out once the import held 20,000 (`comment-limit`). */
  readonly omittedComments: number;

  /** Attachments the source references, which are never copied. */
  readonly attachmentCount: number;

  /** Why no task will be created for the item, or `null`. */
  readonly skip: ImportSkipCode | null;
  // #endregion
}
