import { fc, test } from '@fast-check/vitest';
import { describe, expect, it } from 'vitest';

import type { HierarchyNode } from '../../value-objects/import/hierarchy-node.value-object.js';
import type { SourceItem } from '../../value-objects/import/source-item.value-object.js';
import { MAX_DIRECT_SUBTASKS, MAX_LEVELS, resolveHierarchy } from './import-hierarchy.policy.js';

const EMPTY = { value: null, unreadable: false } as const;

/** A row of a CSV file with an id, a parent and a list. */
function row(id: string, parent: string | null = null, list: string = 'Produit'): SourceItem {
  return {
    sourceRef: id,
    line: null,
    listRef: list,
    sourceId: id,
    parentSourceId: parent,
    name: `Tâche ${id}`,
    description: null,
    status: null,
    statusCategory: null,
    resolution: null,
    priority: null,
    assignees: [],
    labels: [],
    dueDate: EMPTY,
    startDate: EMPTY,
    estimateMinutes: EMPTY,
    checklist: [],
    comments: [],
    omittedComments: 0,
    attachmentCount: 0,
    skip: null,
  };
}

const shape = (nodes: readonly HierarchyNode[], items: readonly SourceItem[]) =>
  nodes.map((node) => [
    items[node.itemIndex]?.sourceId,
    node.parentNode === null ? null : items[nodes[node.parentNode]?.itemIndex ?? -1]?.sourceId,
    node.level,
    node.issues,
  ]);

describe('resolveHierarchy: trees of three levels and 25 direct subtasks', () => {
  it('places each subtask after its parent, even when the file lists it first', () => {
    const items = [row('B', 'A'), row('A'), row('C')];
    expect(shape(resolveHierarchy(items), items)).toEqual([
      ['A', null, 1, []],
      ['B', 'A', 2, []],
      ['C', null, 1, []],
    ]);
  });

  it('creates an item whose parent is absent, itself or skipped at the top level', () => {
    const items = [
      row('A', 'ghost'),
      row('B', 'B'),
      { ...row('C'), skip: 'name-missing' as const },
      row('D', 'C'),
    ];
    expect(shape(resolveHierarchy(items), items)).toEqual([
      ['A', null, 1, ['parent-missing']],
      ['B', null, 1, ['parent-missing']],
      ['D', null, 1, ['parent-missing']],
    ]);
  });

  it('breaks a cycle by creating its members at the top level and keeps the rows hanging from it', () => {
    const items = [row('A', 'B'), row('B', 'A'), row('C', 'A')];
    expect(shape(resolveHierarchy(items), items)).toEqual([
      ['A', null, 1, ['parent-missing']],
      ['C', 'A', 2, []],
      ['B', null, 1, ['parent-missing']],
    ]);
  });

  it('attaches an item below the third level to its level-2 ancestor', () => {
    const items = [row('A'), row('B', 'A'), row('C', 'B'), row('D', 'C'), row('E', 'D')];
    expect(shape(resolveHierarchy(items), items)).toEqual([
      ['A', null, 1, []],
      ['B', 'A', 2, []],
      ['C', 'B', 3, []],
      ['D', 'B', 3, ['depth-exceeded']],
      ['E', 'B', 3, ['depth-exceeded']],
    ]);
  });

  it('creates the 26th direct subtask and its own subtasks at the top level', () => {
    const items = [
      row('P'),
      ...Array.from({ length: 26 }, (_, index) => row(`S${String(index)}`, 'P')),
      row('X', 'S25'),
    ];
    const nodes = resolveHierarchy(items);
    expect(shape(nodes, items).slice(-2)).toEqual([
      ['S25', null, 1, ['subtask-limit']],
      ['X', 'S25', 2, []],
    ]);
  });

  it('makes a subtask follow the list of its top-level ancestor', () => {
    const items = [row('A', null, 'Produit'), row('B', 'A', 'Marketing')];
    expect(resolveHierarchy(items).map((node) => node.listRef)).toEqual(['Produit', 'Produit']);
  });

  test.prop([fc.array(fc.option(fc.nat({ max: 60 }), { nil: null }), { maxLength: 60 })])(
    'never builds more than three levels, 25 children or a parent after its subtask',
    (parents) => {
      const items = parents.map((parent, index) =>
        row(String(index), parent === null ? null : String(parent)),
      );
      const nodes = resolveHierarchy(items);
      expect(nodes).toHaveLength(items.length);
      const children = new Map<number, number>();
      nodes.forEach((node, index) => {
        expect(node.level).toBeLessThanOrEqual(MAX_LEVELS);
        if (node.parentNode === null) {
          expect(node.level).toBe(1);
          return;
        }
        expect(node.parentNode).toBeLessThan(index);
        expect(node.level).toBe((nodes[node.parentNode]?.level ?? 0) + 1);
        children.set(node.parentNode, (children.get(node.parentNode) ?? 0) + 1);
      });
      for (const count of children.values()) expect(count).toBeLessThanOrEqual(MAX_DIRECT_SUBTASKS);
    },
  );
});
