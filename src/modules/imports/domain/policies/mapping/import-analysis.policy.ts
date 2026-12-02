import type { AnalysisMember } from '../../value-objects/import/analysis-member.value-object.js';
import type { AnalysisStatus } from '../../value-objects/import/analysis-status.value-object.js';
import type { ImportAnalysis } from '../../value-objects/import/import-analysis.value-object.js';
import type { ImportSpaceStatuses } from '../../value-objects/import/import-space-statuses.value-object.js';
import type { SourceDocument } from '../../value-objects/import/source-document.value-object.js';
import type { SourcePerson } from '../../value-objects/import/source-person.value-object.js';
import { resolveHierarchy } from './import-hierarchy.policy.js';
import { suggestStatus } from './status-suggestion.policy.js';

/** Distinct statuses and people the analysis lists at most (`ImportAnalysis`). */
export const MAX_ANALYSIS_VALUES: number = 200;

/** Comments of one import at most, the rest dropped (`comment-limit`, "Bounds"). */
export const MAX_IMPORT_COMMENTS: number = 20_000;

/** Items of a checklist at most (`checklist-limit`). */
export const MAX_CHECKLIST_ITEMS: number = 100;

/** A tally of one distinct value, in order of first appearance. */
interface Tally {
  // #region Properties
  /** Order of first appearance, which breaks ties. */
  readonly order: number;

  /** How many times it is used. */
  uses: number;
  // #endregion
}

/** Keeps the most used first, then the first seen, and bounds the list to 200. */
function mostUsed<TEntry extends Tally>(
  entries: Iterable<TEntry>,
): { readonly kept: readonly TEntry[]; readonly omitted: number } {
  const sorted = [...entries].sort(
    (left, right) => right.uses - left.uses || left.order - right.order,
  );
  return {
    kept: sorted.slice(0, MAX_ANALYSIS_VALUES),
    omitted: Math.max(0, sorted.length - MAX_ANALYSIS_VALUES),
  };
}

/**
 * Analyzes a document for the target space (`ImportAnalysis` of `openapi/public/imports.yaml`):
 * the trees the run will create (`resolveHierarchy`), the counts without the skipped items, the
 * lists, the 200 most used statuses with their suggestion for the space's statuses, the 200 most
 * used people (assignees and comment authors) and the columns. Comments are counted up to 20,000
 * and checklists up to 100 items each, as the run creates them.
 */
export function analyzeDocument(
  document: SourceDocument,
  statuses: ImportSpaceStatuses,
): ImportAnalysis {
  const nodes = resolveHierarchy(document.items);
  const listCounts = new Map<string, number>();
  const statusTallies = new Map<string, Tally & { category: string | null }>();
  const people = new Map<
    string,
    Tally & { person: SourcePerson; tasks: number; comments: number }
  >();
  let comments = 0;
  let checklistItems = 0;
  let attachments = 0;

  const tallyPerson = (person: SourcePerson, kind: 'tasks' | 'comments'): void => {
    let entry = people.get(person.value);
    if (entry === undefined) {
      entry = { order: people.size, uses: 0, person, tasks: 0, comments: 0 };
      people.set(person.value, entry);
    } else if (
      (entry.person.displayName === null && person.displayName !== null) ||
      (entry.person.email === null && person.email !== null)
    ) {
      entry.person = {
        value: person.value,
        displayName: entry.person.displayName ?? person.displayName,
        email: entry.person.email ?? person.email,
      };
    }
    entry.uses += 1;
    entry[kind] += 1;
  };

  for (const node of nodes) {
    const item = document.items[node.itemIndex];
    if (item === undefined) continue;
    listCounts.set(node.listRef, (listCounts.get(node.listRef) ?? 0) + 1);
    if (item.status !== null) {
      const tally = statusTallies.get(item.status) ?? {
        order: statusTallies.size,
        uses: 0,
        category: null,
      };
      tally.uses += 1;
      tally.category ??= item.statusCategory;
      statusTallies.set(item.status, tally);
    }
    for (const person of item.assignees) tallyPerson(person, 'tasks');
    for (const comment of item.comments)
      if (comment.author !== null) tallyPerson(comment.author, 'comments');
    comments += item.comments.length;
    checklistItems += Math.min(
      MAX_CHECKLIST_ITEMS,
      item.checklist.filter((entry) => entry.text.trim() !== '').length,
    );
    attachments += item.attachmentCount;
  }

  const statusList = mostUsed(
    [...statusTallies].map(([value, tally]) => Object.assign(tally, { value })),
  );
  const memberList = mostUsed(people.values());
  return {
    taskCount: nodes.filter((node) => node.level === 1).length,
    subtaskCount: nodes.filter((node) => node.level > 1).length,
    commentCount: Math.min(comments, MAX_IMPORT_COMMENTS),
    checklistItemCount: checklistItems,
    skippedCount: document.items.filter((item) => item.skip !== null).length,
    attachmentCount: attachments,
    lists: document.lists.map((list) => ({
      sourceRef: list.sourceRef,
      name: list.name,
      taskCount: listCounts.get(list.sourceRef) ?? 0,
    })),
    statuses: statusList.kept.map((tally): AnalysisStatus => ({
      value: tally.value,
      taskCount: tally.uses,
      suggestedStatus: suggestStatus(tally.value, tally.category, statuses),
    })),
    statusesOmitted: statusList.omitted,
    members: memberList.kept.map((entry): AnalysisMember => ({
      value: entry.person.value,
      displayName: entry.person.displayName,
      email: entry.person.email,
      taskCount: entry.tasks,
      commentCount: entry.comments,
    })),
    membersOmitted: memberList.omitted,
    columns: document.columns,
  };
}
