import { readPriority } from '../parsing/import-cell.policy.js';
import { codePointLength, cutCodePoints, foldText } from '../parsing/import-text.policy.js';
import { MAX_VALUE_LENGTH } from '../parsing/tabular-reader.policy.js';
import type { ImportAnalysis } from '../../value-objects/import/import-analysis.value-object.js';
import type { ImportCancelReason } from '../../value-objects/import/import-cancel-reason.value-object.js';
import type { ImportIssueCode } from '../../value-objects/import/import-issue-code.value-object.js';
import type { ImportMapping } from '../../value-objects/import/import-mapping.value-object.js';
import type { ImportPlan } from '../../value-objects/import/import-plan.value-object.js';
import type { ImportStatusKey } from '../../value-objects/import/import-status-key.value-object.js';
import type { ImportWriteContext } from '../../value-objects/import/import-write-context.value-object.js';
import type { PlannedTask } from '../../value-objects/import/planned-task.value-object.js';
import type { ReportRow } from '../../value-objects/import/report-row.value-object.js';
import type { SourceChecklistItem } from '../../value-objects/import/source-checklist-item.value-object.js';
import type { SourceComment } from '../../value-objects/import/source-comment.value-object.js';
import type { SourceDocument } from '../../value-objects/import/source-document.value-object.js';
import type { SourceItem } from '../../value-objects/import/source-item.value-object.js';
import { MAX_CHECKLIST_ITEMS, MAX_IMPORT_COMMENTS } from './import-analysis.policy.js';
import { resolveHierarchy } from './import-hierarchy.policy.js';

/** Bounds of a task (`openapi/public/tasks.yaml`), which an import adjusts to. */
const MAX_NAME = 300;
const MAX_DESCRIPTION = 50_000;
const MAX_LABELS = 20;
const MAX_LABEL = 32;
const MAX_ASSIGNEES = 20;
const MAX_CHECKLIST_TEXT = 300;
const MAX_COMMENT = 5_000;

/** The issues of one item, each code once, in the order they were met. */
class ItemIssues {
  // #region Properties
  /** The codes met so far. */
  public readonly codes: ImportIssueCode[] = [];
  // #endregion

  // #region Methods
  /** Records a code once. */
  public add(code: ImportIssueCode): void {
    if (!this.codes.includes(code)) this.codes.push(code);
  }
  // #endregion
}

/**
 * The cancel reason of a task created `cancelled` ("Statuses"): `duplicate` for the Jira
 * resolution `Duplicate`, `wontdo` for `Won't Do` or `Won't Fix`, `obsolete` otherwise.
 */
export function cancelReasonOf(resolution: string | null): ImportCancelReason {
  const folded = resolution === null ? '' : foldText(resolution);
  if (folded === 'duplicate') return 'duplicate';
  if (folded === "won't do" || folded === "won't fix") return 'wontdo';
  return 'obsolete';
}

/**
 * The status of an item ("Statuses"): its mapped status, else the suggestion of the analysis;
 * without either, `todo` with the source value as a label (`status-unmatched`); a status the space
 * hid before the write, `todo` with the source value as a label (`status-hidden`). An item
 * without a status is created `todo`.
 */
function statusOf(
  item: SourceItem,
  analysis: ImportAnalysis,
  mapping: ImportMapping,
  context: ImportWriteContext,
  issues: ItemIssues,
): { readonly status: ImportStatusKey; readonly label: string | null } {
  if (item.status === null) return { status: 'todo', label: null };
  const chosen =
    mapping.statusMapping.find((entry) => entry.value === item.status)?.status ??
    analysis.statuses.find((entry) => entry.value === item.status)?.suggestedStatus ??
    null;
  if (chosen === null) {
    issues.add('status-unmatched');
    return { status: 'todo', label: item.status };
  }
  if (context.statuses[chosen].hidden) {
    issues.add('status-hidden');
    return { status: 'todo', label: item.status };
  }
  return { status: chosen, label: null };
}

/** The labels of an item, the status label first, bounded as a task's ("Labels", "Trello"). */
function labelsOf(values: readonly string[], issues: ItemIssues): readonly string[] {
  const labels: string[] = [];
  const keys = new Set<string>();
  for (const value of values) {
    let label = value.trim();
    if (label === '') continue;
    if (codePointLength(label) > MAX_LABEL) {
      label = cutCodePoints(label, MAX_LABEL).trim();
      issues.add('label-truncated');
    }
    const key = label.normalize('NFC').toLowerCase();
    if (keys.has(key)) continue;
    if (labels.length === MAX_LABELS) {
      issues.add('label-limit');
      break;
    }
    keys.add(key);
    labels.push(label);
  }
  return labels;
}

/** The assignees of an item through the member mapping, eligible at the write ("People"). */
function assigneesOf(
  item: SourceItem,
  mapping: ImportMapping,
  context: ImportWriteContext,
  issues: ItemIssues,
): readonly string[] {
  const assignees: string[] = [];
  for (const person of item.assignees) {
    const userId = mapping.memberMapping
      .find((entry) => entry.value === person.value)
      ?.userId.toLowerCase();
    if (userId === undefined) {
      issues.add('member-unmatched');
    } else if (!context.eligibleUserIds.has(userId)) {
      issues.add('member-no-longer-eligible');
    } else if (!assignees.includes(userId)) {
      if (assignees.length === MAX_ASSIGNEES) {
        issues.add('assignee-limit');
        continue;
      }
      assignees.push(userId);
    }
  }
  return assignees;
}

/** The checklist of an item: empty items dropped, 100 items of 300 characters at most. */
function checklistOf(
  items: readonly SourceChecklistItem[],
  issues: ItemIssues,
): readonly SourceChecklistItem[] {
  const kept: SourceChecklistItem[] = [];
  for (const entry of items) {
    let text = entry.text.trim();
    if (text === '') continue;
    if (kept.length === MAX_CHECKLIST_ITEMS) {
      issues.add('checklist-limit');
      break;
    }
    if (codePointLength(text) > MAX_CHECKLIST_TEXT) {
      text = cutCodePoints(text, MAX_CHECKLIST_TEXT).trim();
      issues.add('checklist-item-truncated');
    }
    kept.push({ text, done: entry.done });
  }
  return kept;
}

/**
 * The body of an imported comment ("Comments"): the header line `**<source author>**,
 * <YYYY-MM-DD>:`, an empty line and the source text, cut to 5,000 characters. A source `@name`
 * stays text.
 */
export function commentBody(
  comment: SourceComment,
  names: ReadonlyMap<string, string>,
): { readonly body: string; readonly truncated: boolean } {
  const author =
    comment.author === null
      ? '?'
      : (comment.author.displayName ?? names.get(comment.author.value) ?? comment.author.value);
  const header = comment.date === null ? `**${author}**:` : `**${author}**, ${comment.date}:`;
  const text = comment.text.trim();
  const full = text === '' ? header : `${header}\n\n${text}`;
  return codePointLength(full) > MAX_COMMENT
    ? { body: cutCodePoints(full, MAX_COMMENT).trimEnd(), truncated: true }
    : { body: full, truncated: false };
}

/**
 * Draws the plan of a run ("What is written" of `openapi/public/imports.yaml`) from the document
 * read again, the analysis the mapping was checked against, the mapping, and what the write
 * transaction read: one list per source list, the tasks in the order of `resolveHierarchy` with
 * every field bounded to the limits of a task, their checklists and comments (20,000 per import),
 * and one report row per item, or per issue of an adjusted item.
 */
export function planImport(
  document: SourceDocument,
  analysis: ImportAnalysis,
  mapping: ImportMapping,
  context: ImportWriteContext,
): ImportPlan {
  const nodes = resolveHierarchy(document.items);
  const names = new Map<string, string>(
    analysis.members.flatMap((member) =>
      member.displayName === null ? [] : [[member.value, member.displayName] as const],
    ),
  );
  const listIndexes = new Map(document.lists.map((list, index) => [list.sourceRef, index]));
  const taskOfItem = new Map<number, number>();
  const issuesOfItem = new Map<number, ItemIssues>();
  const tasks: PlannedTask[] = [];
  let comments = 0;

  nodes.forEach((node) => {
    const item = document.items[node.itemIndex];
    if (item === undefined) return;
    const issues = new ItemIssues();
    for (const code of node.issues) issues.add(code);

    let name = item.name.trim();
    if (codePointLength(name) > MAX_NAME) {
      name = cutCodePoints(name, MAX_NAME).trim();
      issues.add('name-truncated');
    }
    let description = item.description;
    if (description !== null && codePointLength(description) > MAX_DESCRIPTION) {
      description = cutCodePoints(description, MAX_DESCRIPTION);
      issues.add('description-truncated');
    }
    const { status, label } = statusOf(item, analysis, mapping, context, issues);
    const priority = readPriority(item.priority, context.source);
    if (priority === 'unmatched') issues.add('priority-unmatched');
    const assigneeIds = assigneesOf(item, mapping, context, issues);
    const labels = labelsOf(label === null ? item.labels : [label, ...item.labels], issues);
    if (item.dueDate.unreadable || item.startDate.unreadable) issues.add('date-unreadable');
    const dueDate = item.dueDate.value;
    let startDate = item.startDate.value;
    if (startDate !== null && (dueDate === null || startDate > dueDate)) {
      startDate = null;
      issues.add('date-unreadable');
    }
    if (item.estimateMinutes.unreadable) issues.add('estimate-unreadable');
    const checklist = checklistOf(item.checklist, issues);
    const bodies: string[] = [];
    for (const comment of item.comments) {
      if (comments === MAX_IMPORT_COMMENTS) {
        issues.add('comment-limit');
        break;
      }
      const { body, truncated } = commentBody(comment, names);
      if (truncated) issues.add('comment-truncated');
      bodies.push(body);
      comments += 1;
    }
    if (item.omittedComments > 0) issues.add('comment-limit');
    if (item.attachmentCount > 0) issues.add('attachment-dropped');

    const parentIndex = node.parentNode === null ? null : (nodes[node.parentNode] ?? null);
    taskOfItem.set(node.itemIndex, tasks.length);
    issuesOfItem.set(node.itemIndex, issues);
    tasks.push({
      itemIndex: node.itemIndex,
      listIndex: listIndexes.get(node.listRef) ?? 0,
      parentIndex: parentIndex === null ? null : (taskOfItem.get(parentIndex.itemIndex) ?? null),
      name,
      description,
      status,
      cancelReason: status === 'cancelled' ? cancelReasonOf(item.resolution) : null,
      priority: priority === null || priority === 'unmatched' ? 'moyenne' : priority,
      assigneeIds,
      labels,
      dueDate,
      startDate,
      estimateMinutes: item.estimateMinutes.value,
      checklist,
      comments: bodies,
    });
  });

  const report: ReportRow[] = [];
  let skippedCount = 0;
  let adjustedCount = 0;
  document.items.forEach((item, index) => {
    const sourceRef = cutCodePoints(item.sourceRef, MAX_VALUE_LENGTH);
    const taskIndex = taskOfItem.get(index);
    if (taskIndex === undefined) {
      skippedCount += 1;
      report.push({
        sourceRef,
        line: item.line,
        outcome: 'skipped',
        code: item.skip ?? 'parent-missing',
        taskIndex: null,
      });
      return;
    }
    const codes = issuesOfItem.get(index)?.codes ?? [];
    if (codes.length === 0) {
      report.push({ sourceRef, line: item.line, outcome: 'created', code: null, taskIndex });
      return;
    }
    adjustedCount += 1;
    for (const code of codes) {
      report.push({ sourceRef, line: item.line, outcome: 'adjusted', code, taskIndex });
    }
  });
  return { lists: document.lists, tasks, report, skippedCount, adjustedCount };
}
