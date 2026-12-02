import type { HierarchyNode } from '../../value-objects/import/hierarchy-node.value-object.js';
import type { SourceItem } from '../../value-objects/import/source-item.value-object.js';

/** Levels of a tree of tasks at most: task, subtask, sub-subtask (`tasks.yaml`). */
export const MAX_LEVELS: number = 3;

/** Direct subtasks of a task at most (`tasks.yaml`). */
export const MAX_DIRECT_SUBTASKS: number = 25;

/** What the placement of one item still needs: its source parent node and that node's chain. */
interface Pending {
  // #region Properties
  /** The item to place. */
  readonly item: number;

  /** The node of its source parent, `null` for a root. */
  readonly parentNode: number | null;

  /** The nodes from the top-level ancestor down to that parent, by level. */
  readonly chain: readonly number[];

  /** Whether the source names a parent the import cannot use. */
  readonly parentMissing: boolean;
  // #endregion
}

/**
 * Marks the items whose parent chain loops back to them: they are created top-level
 * (`parent-missing`: "parent absent or in a cycle").
 */
function cyclicItems(parentOf: ReadonlyMap<number, number>): ReadonlySet<number> {
  const state = new Map<number, 'cycle' | 'clear'>();
  for (const start of parentOf.keys()) {
    const path: number[] = [];
    const onPath = new Set<number>();
    let current: number | undefined = start;
    while (current !== undefined && !state.has(current) && !onPath.has(current)) {
      path.push(current);
      onPath.add(current);
      current = parentOf.get(current);
    }
    const loopStart = current !== undefined && onPath.has(current) ? path.indexOf(current) : -1;
    path.forEach((item, index) => {
      state.set(item, loopStart >= 0 && index >= loopStart ? 'cycle' : 'clear');
    });
  }
  return new Set([...state].flatMap(([item, mark]) => (mark === 'cycle' ? [item] : [])));
}

/**
 * Places the items the import keeps into trees of three levels at most ("Jira" and `ImportIssueCode`
 * of `openapi/public/imports.yaml`): an item whose `parentSourceId` names no kept item, itself, or
 * an item of a cycle is created top-level (`parent-missing`); an item below the third level is
 * attached to its level-2 ancestor (`depth-exceeded`); the 26th direct subtask of a task and those
 * after it are created top-level with their own subtasks (`subtask-limit`). A subtask follows the
 * list of its top-level ancestor. The nodes come in creation order: roots in source order, each
 * followed by its subtree, so every parent precedes its subtasks.
 */
export function resolveHierarchy(items: readonly SourceItem[]): readonly HierarchyNode[] {
  const byId = new Map<string, number>();
  items.forEach((item, index) => {
    if (item.skip === null && item.sourceId !== null && !byId.has(item.sourceId)) {
      byId.set(item.sourceId, index);
    }
  });
  const sourceParent = new Map<number, number>();
  const missing = new Set<number>();
  items.forEach((item, index) => {
    if (item.skip !== null || item.parentSourceId === null) return;
    const parent = byId.get(item.parentSourceId);
    if (parent === undefined || parent === index) missing.add(index);
    else sourceParent.set(index, parent);
  });
  for (const item of cyclicItems(sourceParent)) {
    sourceParent.delete(item);
    missing.add(item);
  }
  const children = new Map<number, number[]>();
  for (const [child, parent] of sourceParent) {
    const siblings = children.get(parent);
    if (siblings === undefined) children.set(parent, [child]);
    else siblings.push(child);
  }
  for (const list of children.values()) list.sort((left, right) => left - right);

  const nodes: HierarchyNode[] = [];
  const childCounts = new Map<number, number>();
  const stack: Pending[] = items
    .flatMap((item, index) =>
      item.skip === null && !sourceParent.has(index)
        ? [{ item: index, parentNode: null, chain: [], parentMissing: missing.has(index) }]
        : [],
    )
    .reverse();
  for (let pending = stack.pop(); pending !== undefined; pending = stack.pop()) {
    const issues: HierarchyNode['issues'][number][] = pending.parentMissing
      ? ['parent-missing']
      : [];
    let parentNode = pending.parentNode;
    let chain = pending.chain;
    if (parentNode !== null && chain.length >= MAX_LEVELS) {
      chain = chain.slice(0, MAX_LEVELS - 1);
      parentNode = chain.at(-1) ?? null;
      issues.push('depth-exceeded');
    }
    if (parentNode !== null && (childCounts.get(parentNode) ?? 0) >= MAX_DIRECT_SUBTASKS) {
      parentNode = null;
      chain = [];
      issues.push('subtask-limit');
    }
    const parent = parentNode === null ? undefined : nodes[parentNode];
    const node: HierarchyNode = {
      itemIndex: pending.item,
      parentNode,
      level: chain.length + 1,
      listRef: parent?.listRef ?? items[pending.item]?.listRef ?? '',
      issues,
    };
    const index = nodes.push(node) - 1;
    if (parentNode !== null) childCounts.set(parentNode, (childCounts.get(parentNode) ?? 0) + 1);
    const nextChain = [...chain, index];
    for (const child of [...(children.get(pending.item) ?? [])].reverse()) {
      stack.push({ item: child, parentNode: index, chain: nextChain, parentMissing: false });
    }
  }
  return nodes;
}
