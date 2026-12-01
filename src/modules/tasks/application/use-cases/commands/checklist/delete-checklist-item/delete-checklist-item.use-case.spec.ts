import { describe, expect, it } from 'vitest';

import {
  ATELIER_NORD,
  CAD_482,
  CAMILLE,
  HUGO,
  InMemorySpaceDirectory,
  InMemoryTasks,
  MAQUETTE_VALIDEE,
  NADIA,
  RECETTE,
  atelierNordMembers,
  refusalOf,
  sprint14SharedWith,
  taskState,
  archiveFrom,
} from '../../../tasks.fixture.js';
import type { DeleteChecklistItemInput } from './delete-checklist-item.input.js';
import { DeleteChecklistItem } from './delete-checklist-item.use-case.js';

/**
 * Builds the removal of "Maquette validée" of CAD-482 by Camille Martin.
 *
 * @param overrides - Fields to replace.
 * @returns The input.
 */
function removal(overrides: Partial<DeleteChecklistItemInput> = {}): DeleteChecklistItemInput {
  return {
    organizationId: ATELIER_NORD,
    actorUserId: CAMILLE,
    taskKey: 'CAD-482',
    checklistItemId: MAQUETTE_VALIDEE,
    expectedVersions: null,
    ...overrides,
  };
}

/** A use case on Atelier Nord holding CAD-482. */
function atelierNord(): { readonly tasks: InMemoryTasks; readonly useCase: DeleteChecklistItem } {
  const tasks = new InMemoryTasks({ tasks: [taskState()] });
  return {
    tasks,
    useCase: new DeleteChecklistItem(tasks, atelierNordMembers(), new InMemorySpaceDirectory()),
  };
}

describe('DeleteChecklistItem: an item is removed', () => {
  it('removes a ticked item, takes the next version and appends task.updated.v1 with checklist', async () => {
    const { tasks, useCase } = atelierNord();

    const result = await useCase.execute(removal());

    expect(result).toEqual({ version: 13 });
    expect(tasks.stored(CAD_482).checklist.map((item) => item.id)).toEqual([RECETTE]);
    expect(tasks.trace).toContain('tasks.deleteChecklistItem');
    expect(tasks.events).toEqual([
      {
        kind: 'updated',
        key: 'CAD-482',
        version: 13,
        changed: ['checklist'],
        actor: { type: 'user', id: CAMILLE },
      },
    ]);
    expect(tasks.activity.size).toBe(0);
  });

  it('accepts If-Match with the current version', async () => {
    const { useCase } = atelierNord();

    expect(await useCase.execute(removal({ expectedVersions: [12] }))).toEqual({ version: 13 });
  });

  it('answers checklist-item-not-found to a second removal of the same item and emits nothing more', async () => {
    const { tasks, useCase } = atelierNord();
    await useCase.execute(removal());

    expect(await refusalOf(useCase.execute(removal()))).toEqual({
      reason: 'checklist-item-not-found',
    });
    expect(tasks.events).toHaveLength(1);
    expect(tasks.stored(CAD_482).version).toBe(13);
  });
});

describe('DeleteChecklistItem: the refusals', () => {
  it('refuses an item the task does not have with checklist-item-not-found, deleting nothing', async () => {
    const { tasks, useCase } = atelierNord();

    expect(
      await refusalOf(
        useCase.execute(removal({ checklistItemId: '019a7300-0000-7000-8000-0000000000ff' })),
      ),
    ).toEqual({ reason: 'checklist-item-not-found' });
    expect(tasks.trace).not.toContain('tasks.deleteChecklistItem');
    expect(tasks.events).toEqual([]);
  });

  it('refuses another version with the stored one, before an unknown item', async () => {
    const { tasks, useCase } = atelierNord();

    expect(
      await refusalOf(
        useCase.execute(
          removal({
            expectedVersions: [5],
            checklistItemId: '019a7300-0000-7000-8000-0000000000ff',
          }),
        ),
      ),
    ).toEqual({ reason: 'version-mismatch', version: 12 });
    expect(tasks.stored(CAD_482).checklist).toHaveLength(2);
  });

  it('refuses a guest as task-not-found', async () => {
    const { useCase } = atelierNord();

    expect(await refusalOf(useCase.execute(removal({ actorUserId: NADIA })))).toEqual({
      reason: 'task-not-found',
    });
  });
});

describe('DeleteChecklistItem: a removal needs edit on the list of the task', () => {
  it.each(['view', 'comment'] as const)(
    'refuses a member with %s on Sprint 14 as role-insufficient, removing nothing',
    async (role) => {
      const tasks = InMemoryTasks.withCad482();
      const useCase = new DeleteChecklistItem(
        tasks,
        atelierNordMembers(),
        sprint14SharedWith({ [HUGO]: role }),
      );

      expect(await refusalOf(useCase.execute(removal({ actorUserId: HUGO })))).toEqual({
        reason: 'role-insufficient',
        role,
      });
      expect(tasks.stored(CAD_482).checklist).toHaveLength(2);
      expect(tasks.trace).not.toContain('tasks.deleteChecklistItem');
      expect(tasks.events).toEqual([]);
    },
  );
});

describe('DeleteChecklistItem: an archived task refuses the removal with task-archived', () => {
  it('answers task-archived with its key, before If-Match, and writes nothing', async () => {
    const tasks = new InMemoryTasks({ tasks: [taskState({ archive: archiveFrom(CAD_482) })] });
    const useCase = new DeleteChecklistItem(
      tasks,
      atelierNordMembers(),
      new InMemorySpaceDirectory(),
    );

    expect(await refusalOf(useCase.execute(removal({ expectedVersions: [3] })))).toEqual({
      reason: 'task-archived',
      key: 'CAD-482',
    });
    expect(tasks.stored(CAD_482)).toEqual(taskState({ archive: archiveFrom(CAD_482) }));
    expect(tasks.trace).not.toContain('tasks.deleteChecklistItem');
    expect(tasks.events).toEqual([]);
  });
});
