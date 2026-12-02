import { describe, expect, it } from 'vitest';

import {
  ATELIER_NORD,
  CAMILLE,
  InMemorySpaceDirectory,
  InMemoryTasks,
  NOW,
  PRODUIT,
  SPRINT_14,
  atelierNordMembers,
  placedSpace,
} from '../../../tasks.fixture.js';
import type { CreateImportedTasksInput } from './create-imported-tasks.input.js';
import { CreateImportedTasks } from './create-imported-tasks.use-case.js';

const IMPORT = '019a7010-5c6d-7e8f-9a0b-1c2d3e4f5a60';

const task: CreateImportedTasksInput['tasks'][number] = {
  listId: SPRINT_14,
  parentIndex: null,
  name: 'Refondre l’écran de connexion SSO',
  description: 'Voir la **maquette**.',
  status: 'progress',
  cancelReason: null,
  priority: 'haute',
  assigneeIds: [CAMILLE],
  labels: ['Auth'],
  dueDate: '2026-11-20',
  startDate: '2026-11-10',
  estimateMinutes: 480,
  checklist: [
    { text: 'Maquette', done: true },
    { text: 'Recette', done: false },
  ],
};

function setup() {
  const tasks = new InMemoryTasks();
  return {
    tasks,
    useCase: new CreateImportedTasks(tasks, atelierNordMembers(), new InMemorySpaceDirectory()),
  };
}

function input(tasks: CreateImportedTasksInput['tasks']): CreateImportedTasksInput {
  return {
    organizationId: ATELIER_NORD,
    actorUserId: CAMILLE,
    importId: IMPORT,
    spaceId: PRODUIT,
    statuses: placedSpace().statuses,
    tasks,
  };
}

describe('CreateImportedTasks', () => {
  it('creates parents before subtasks with the next keys, by the importer, without assignment facts', async () => {
    const { tasks, useCase } = setup();
    const output = await useCase.execute(
      input([task, { ...task, parentIndex: 0, name: 'Ajouter le bouton Google', checklist: [] }]),
    );
    expect(output.tasks.map((created) => created.key)).toEqual(['CAD-496', 'CAD-497']);
    const [parent, child] = output.tasks;
    expect(tasks.stored(parent?.taskId ?? '')).toMatchObject({
      status: 'progress',
      priority: 'haute',
      assigneeIds: [CAMILLE],
      labels: ['Auth'],
      createdBy: { type: 'user', id: CAMILLE },
    });
    expect(tasks.stored(child?.taskId ?? '')).toMatchObject({ parentId: parent?.taskId });
    expect(tasks.entriesOf(parent?.taskId ?? '')).toEqual([
      expect.objectContaining({ occurredAt: NOW, change: { kind: 'create' } }),
    ]);
    expect(tasks.events.map((event) => [event.kind, 'key' in event ? event.key : null])).toEqual([
      ['created', 'CAD-496'],
      ['created', 'CAD-497'],
    ]);
    expect(tasks.trace).toContain('tasks.insertImportedChecklists');
  });

  it('creates nothing for an empty import', async () => {
    const { tasks, useCase } = setup();
    await expect(useCase.execute(input([]))).resolves.toEqual({ tasks: [] });
    expect(tasks.events).toEqual([]);
  });

  it('refuses a task that names a later parent before writing anything', async () => {
    const { tasks, useCase } = setup();
    await expect(useCase.execute(input([{ ...task, parentIndex: 1 }, task]))).rejects.toThrow(
      /names a parent after it/u,
    );
    expect(tasks.events).toEqual([]);
  });
});
