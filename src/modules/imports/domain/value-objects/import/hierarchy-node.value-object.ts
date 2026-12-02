/**
 * A source item placed in the tree the import creates: its parent among the nodes, its level and
 * the list it goes to, with the adjustments the placement made.
 */
export interface HierarchyNode {
  // #region Properties
  /** Index of the item in the document. */
  readonly itemIndex: number;

  /** Index of the parent node, always an earlier one; `null` for a top-level task. */
  readonly parentNode: number | null;

  /** 1 for a top-level task, 2 for its subtask, 3 at most. */
  readonly level: number;

  /** `sourceRef` of the list of its top-level ancestor, which every subtask follows. */
  readonly listRef: string;

  /** `parent-missing`, `depth-exceeded` or `subtask-limit`, when the placement changed. */
  readonly issues: readonly ('parent-missing' | 'depth-exceeded' | 'subtask-limit')[];
  // #endregion
}
