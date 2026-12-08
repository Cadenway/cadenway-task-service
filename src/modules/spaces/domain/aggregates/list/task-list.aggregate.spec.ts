import { describe, expect, it } from 'vitest';

import { InvalidListError } from '../../errors/list/invalid-list.error.js';
import { SprintDatesInvalidError } from '../../errors/list/sprint-dates-invalid.error.js';
import {
  ARCHIVED_AT,
  ATELIER_NORD,
  CAMILLE,
  DELETED_AT,
  PRODUIT,
  RESTORED_FROM_TRASH_AT,
  SPRINT_14_GOAL,
  backlogState,
  sprintState,
} from '../../spaces.fixture.js';
import type { ListActor } from '../../value-objects/list/list-actor.value-object.js';
import type { NewTaskList } from '../../value-objects/list/new-task-list.value-object.js';
import type { TaskListArchiveChange } from '../../value-objects/list/task-list-archive-change.value-object.js';
import type { TaskListDraft } from '../../value-objects/list/task-list-draft.value-object.js';
import type { TaskListState } from '../../value-objects/list/task-list-state.value-object.js';
import type { TaskListUpdate } from '../../value-objects/list/task-list-update.value-object.js';
import { TaskList } from './task-list.aggregate.js';

/**
 * Builds the creation of the list "Backlog" of the space "Produit".
 *
 * @param overrides - Fields to replace.
 * @returns The new list.
 */
function newList(overrides: Partial<NewTaskList> = {}): NewTaskList {
  return {
    organizationId: ATELIER_NORD,
    spaceId: PRODUIT,
    name: 'Backlog',
    icon: null,
    color: 'gris',
    sprint: null,
    organizationAccess: true,
    ...overrides,
  };
}

/**
 * Builds the creation of Sprint 14 with its dates and goal.
 *
 * @param overrides - Fields to replace.
 * @returns The new sprint.
 */
function newSprint(overrides: Partial<NewTaskList> = {}): NewTaskList {
  return newList({
    name: 'Sprint 14',
    color: 'indigo',
    sprint: { startDate: '2026-11-03', endDate: '2026-11-17', goal: SPRINT_14_GOAL },
    ...overrides,
  });
}

/**
 * Restores Sprint 14, or another state.
 *
 * @param overrides - Fields to replace.
 * @returns The list.
 */
function sprint14(overrides: Partial<TaskListState> = {}): TaskList {
  return TaskList.restore(sprintState(overrides));
}

/**
 * Restores the list "Backlog", which is no sprint.
 *
 * @param overrides - Fields to replace.
 * @returns The list.
 */
function backlog(overrides: Partial<TaskListState> = {}): TaskList {
  return TaskList.restore(backlogState(overrides));
}

describe('TaskList.create: the name is trimmed and has 1 to 80 characters', () => {
  it('trims the name', () => {
    expect(TaskList.create(newList({ name: '  Backlog ' })).name).toBe('Backlog');
  });

  it('refuses an empty name or one made only of spaces', () => {
    expect(() => TaskList.create(newList({ name: '' }))).toThrow(InvalidListError);
    expect(() => TaskList.create(newList({ name: '   ' }))).toThrow(InvalidListError);
  });

  it('accepts a name of 80 characters and refuses one of 81', () => {
    expect(TaskList.create(newList({ name: 'a'.repeat(80) })).name).toHaveLength(80);
    expect(() => TaskList.create(newList({ name: 'a'.repeat(81) }))).toThrow(InvalidListError);
  });

  it('accepts icons from the expanded palette when creating and changing a list', () => {
    const draft: TaskListDraft = TaskList.create(newList({ icon: 'check-square' }));
    expect(draft.icon).toBe('check-square');

    const { list, changed }: TaskListUpdate = backlog({ icon: draft.icon }).update({
      icon: 'kanban',
    });
    expect(changed).toEqual(['icon']);
    expect(list.snapshot.icon).toBe('kanban');
  });

  it('refuses an icon or a color the contract does not list', () => {
    expect(() => TaskList.create(newList({ icon: 'sailboat' as NewTaskList['icon'] }))).toThrow(
      InvalidListError,
    );
    expect(() => TaskList.create(newList({ color: 'turquoise' as NewTaskList['color'] }))).toThrow(
      InvalidListError,
    );
  });

  it('restores an icon of a later release as it is and keeps it through a change that leaves the icon alone', () => {
    const stored: TaskList = backlog({ icon: 'sailboat' });

    const { list, changed }: TaskListUpdate = stored.update({ name: 'Icebox' });

    expect(stored.snapshot.icon).toBe('sailboat');
    expect(changed).toEqual(['name']);
    expect(list.snapshot.icon).toBe('sailboat');
  });

  it('clears an icon of a later release with an explicit null and replaces it with an icon of the set', () => {
    const stored: TaskList = backlog({ icon: 'sailboat' });

    const cleared: TaskListUpdate = stored.update({ icon: null });
    const replaced: TaskListUpdate = stored.update({ icon: 'kanban' });

    expect(cleared.changed).toEqual(['icon']);
    expect(cleared.list.snapshot.icon).toBeNull();
    expect(replaced.changed).toEqual(['icon']);
    expect(replaced.list.snapshot.icon).toBe('kanban');
  });

  it('refuses a list with no organization or no space', () => {
    expect(() => TaskList.create(newList({ organizationId: '' }))).toThrow(InvalidListError);
    expect(() => TaskList.create(newList({ spaceId: '' }))).toThrow(InvalidListError);
  });

  it('creates a list that is no sprint when it has no dates', () => {
    expect(TaskList.create(newList())).toEqual({
      organizationId: ATELIER_NORD,
      spaceId: PRODUIT,
      name: 'Backlog',
      icon: null,
      color: 'gris',
      sprint: null,
      organizationAccess: true,
    });
  });

  it('keeps the switch of the organization off when the creation turns it off', () => {
    expect(TaskList.create(newList({ organizationAccess: false })).organizationAccess).toBe(false);
  });
});

describe('TaskList.create: a sprint ends on or after its first day', () => {
  it('creates Sprint 14 with its dates and its goal', () => {
    const draft: TaskListDraft = TaskList.create(newSprint());

    expect(draft.sprint).toEqual({
      startDate: '2026-11-03',
      endDate: '2026-11-17',
      goal: SPRINT_14_GOAL,
    });
  });

  it('refuses a last day before the first', () => {
    expect(() =>
      TaskList.create(newSprint({ sprint: { startDate: '2026-11-17', endDate: '2026-11-03' } })),
    ).toThrow(SprintDatesInvalidError);
  });

  it('refuses a last day one day before the first', () => {
    expect(() =>
      TaskList.create(newSprint({ sprint: { startDate: '2026-11-03', endDate: '2026-11-02' } })),
    ).toThrow(SprintDatesInvalidError);
  });

  it('allows a sprint of a single day', () => {
    const draft: TaskListDraft = TaskList.create(
      newSprint({ sprint: { startDate: '2026-11-03', endDate: '2026-11-03' } }),
    );

    expect(draft.sprint).toEqual({ startDate: '2026-11-03', endDate: '2026-11-03', goal: null });
  });

  it('orders the dates across a month and a year', () => {
    expect(() =>
      TaskList.create(newSprint({ sprint: { startDate: '2027-01-02', endDate: '2026-12-31' } })),
    ).toThrow(SprintDatesInvalidError);
    expect(
      TaskList.create(newSprint({ sprint: { startDate: '2026-12-31', endDate: '2027-01-02' } }))
        .sprint,
    ).toMatchObject({ startDate: '2026-12-31', endDate: '2027-01-02' });
  });
});

describe('TaskList.create: a sprint date is a real calendar date', () => {
  it.each([
    ['30 February', '2026-02-30'],
    ['29 February of a common year', '2027-02-29'],
    ['29 February of 2100', '2100-02-29'],
    ['month 13', '2026-13-01'],
    ['month 0', '2026-00-10'],
    ['day 0', '2026-11-00'],
    ['31 November', '2026-11-31'],
    ['a day without its zero', '2026-11-3'],
    ['a text', 'next monday'],
    ['an empty text', ''],
    ['a date with a time', '2026-11-03T08:00:00Z'],
  ])('refuses %s as the first day', (_why: string, startDate: string) => {
    expect(() =>
      TaskList.create(newSprint({ sprint: { startDate, endDate: '2100-12-31' } })),
    ).toThrow(InvalidListError);
  });

  it('refuses an impossible last day', () => {
    expect(() =>
      TaskList.create(newSprint({ sprint: { startDate: '2026-11-03', endDate: '2026-11-31' } })),
    ).toThrow(InvalidListError);
  });

  it('is not a sprint-dates error: an impossible date is an invalid list', () => {
    expect(() =>
      TaskList.create(newSprint({ sprint: { startDate: '2026-02-30', endDate: '2026-01-01' } })),
    ).toThrow(InvalidListError);
  });

  it.each(['2028-02-29', '2000-02-29'])(
    'accepts 29 February of the leap year %s',
    (day: string) => {
      expect(
        TaskList.create(newSprint({ sprint: { startDate: day, endDate: day } })).sprint,
      ).toMatchObject({ startDate: day });
    },
  );
});

describe('TaskList.create: the sprint goal is trimmed and 300 characters at most', () => {
  it('trims the goal', () => {
    const draft: TaskListDraft = TaskList.create(
      newSprint({
        sprint: { startDate: '2026-11-03', endDate: '2026-11-17', goal: `  ${SPRINT_14_GOAL} ` },
      }),
    );

    expect(draft.sprint?.goal).toBe(SPRINT_14_GOAL);
  });

  it('keeps no goal when it is left out, null, empty or made of spaces', () => {
    for (const goal of [undefined, null, '', '   ']) {
      const draft: TaskListDraft = TaskList.create(
        newSprint({
          sprint:
            goal === undefined
              ? { startDate: '2026-11-03', endDate: '2026-11-17' }
              : { startDate: '2026-11-03', endDate: '2026-11-17', goal },
        }),
      );

      expect(draft.sprint?.goal).toBeNull();
    }
  });

  it('accepts a goal of 300 characters and refuses one of 301', () => {
    const create = (goal: string): TaskListDraft =>
      TaskList.create(
        newSprint({ sprint: { startDate: '2026-11-03', endDate: '2026-11-17', goal } }),
      );

    expect(create('a'.repeat(300)).sprint?.goal).toHaveLength(300);
    expect(() => create('a'.repeat(301))).toThrow(InvalidListError);
  });
});

describe('TaskList.restore: a stored list is a state a creation or a change could have produced', () => {
  it('restores Sprint 14 unchanged', () => {
    expect(TaskList.restore(sprintState({ version: 3 })).snapshot).toEqual(
      sprintState({ version: 3 }),
    );
  });

  it.each([0, -1, 1.5, Number.NaN])('refuses the version %s', (version: number) => {
    expect(() => sprint14({ version })).toThrow(InvalidListError);
  });

  it('refuses a sprint that ends before it starts, as an invalid list', () => {
    expect(() =>
      sprint14({ sprint: { startDate: '2026-11-17', endDate: '2026-11-03', goal: null } }),
    ).toThrow(InvalidListError);
  });

  it('refuses a sprint goal that is not trimmed or is empty', () => {
    expect(() =>
      sprint14({ sprint: { startDate: '2026-11-03', endDate: '2026-11-17', goal: ' Goal ' } }),
    ).toThrow(InvalidListError);
    expect(() =>
      sprint14({ sprint: { startDate: '2026-11-03', endDate: '2026-11-17', goal: '' } }),
    ).toThrow(InvalidListError);
  });

  it('refuses a name that is not trimmed', () => {
    expect(() => backlog({ name: ' Backlog' })).toThrow(InvalidListError);
  });
});

describe('TaskList.update: a merge patch changes what it names and nothing else', () => {
  it('renames the list and trims its name', () => {
    const { list, changed }: TaskListUpdate = backlog().update({ name: ' Icebox ' });

    expect(changed).toEqual(['name']);
    expect(list.snapshot).toEqual(backlogState({ name: 'Icebox', version: 2 }));
  });

  it('puts back the default icon with null', () => {
    const { list, changed }: TaskListUpdate = backlog({ icon: 'flag' }).update({ icon: null });

    expect(changed).toEqual(['icon']);
    expect(list.snapshot.icon).toBeNull();
  });

  it('changes the color and refuses one the contract does not list', () => {
    expect(backlog().update({ color: 'vert' }).list.snapshot.color).toBe('vert');
    expect(() => backlog().update({ color: 'turquoise' as NewTaskList['color'] })).toThrow(
      InvalidListError,
    );
  });

  it('refuses an empty name', () => {
    expect(() => backlog().update({ name: '  ' })).toThrow(InvalidListError);
  });

  it('lists the changed members in the order of the contract', () => {
    const { changed }: TaskListUpdate = backlog().update({
      sprint: { startDate: '2026-11-03', endDate: '2026-11-17' },
      color: 'vert',
      icon: 'flag',
      name: 'Sprint 15',
    });

    expect(changed).toEqual(['name', 'icon', 'color', 'sprint']);
  });

  it('does not change the list it was called on', () => {
    const list: TaskList = sprint14();

    list.update({ name: 'Sprint 15', sprint: null });

    expect(list.snapshot).toEqual(sprintState());
  });
});

describe('TaskList.update: a change that changes nothing keeps the same instance and version', () => {
  it('returns the same list for an empty patch', () => {
    const list: TaskList = sprint14({ version: 4 });

    const update: TaskListUpdate = list.update({});

    expect(update.list).toBe(list);
    expect(update.changed).toEqual([]);
    expect(update.list.snapshot.version).toBe(4);
  });

  it('returns the same list when the patch sets the values the list already has', () => {
    const list: TaskList = sprint14();

    const update: TaskListUpdate = list.update({
      name: 'Sprint 14',
      icon: null,
      color: 'indigo',
      sprint: { startDate: '2026-11-03', endDate: '2026-11-17', goal: SPRINT_14_GOAL },
    });

    expect(update.list).toBe(list);
    expect(update.changed).toEqual([]);
  });

  it('returns the same list when the patch repeats the dates and leaves the goal out', () => {
    const list: TaskList = sprint14();

    expect(list.update({ sprint: { startDate: '2026-11-03', endDate: '2026-11-17' } }).list).toBe(
      list,
    );
  });

  it('returns the same list when a list is made a list again', () => {
    const list: TaskList = backlog();

    expect(list.update({ sprint: null }).list).toBe(list);
  });
});

describe('TaskList.update: the dates of a sprint and its goal', () => {
  it('moves the dates and keeps the goal the patch leaves out', () => {
    const { list, changed }: TaskListUpdate = sprint14().update({
      sprint: { startDate: '2026-11-04', endDate: '2026-11-18' },
    });

    expect(changed).toEqual(['sprint']);
    expect(list.snapshot.sprint).toEqual({
      startDate: '2026-11-04',
      endDate: '2026-11-18',
      goal: SPRINT_14_GOAL,
    });
    expect(list.snapshot.version).toBe(2);
  });

  it('drops the goal when the patch sets it to null', () => {
    const { list, changed }: TaskListUpdate = sprint14().update({
      sprint: { startDate: '2026-11-03', endDate: '2026-11-17', goal: null },
    });

    expect(changed).toEqual(['sprint']);
    expect(list.snapshot.sprint?.goal).toBeNull();
  });

  it('drops the goal when the patch sets it to an empty text', () => {
    const { list }: TaskListUpdate = sprint14().update({
      sprint: { startDate: '2026-11-03', endDate: '2026-11-17', goal: '  ' },
    });

    expect(list.snapshot.sprint?.goal).toBeNull();
  });

  it('replaces the goal with the trimmed new one, 300 characters at most', () => {
    const { list }: TaskListUpdate = sprint14().update({
      sprint: { startDate: '2026-11-03', endDate: '2026-11-17', goal: '  Livrer le SSO. ' },
    });

    expect(list.snapshot.sprint?.goal).toBe('Livrer le SSO.');
    expect(() =>
      sprint14().update({
        sprint: { startDate: '2026-11-03', endDate: '2026-11-17', goal: 'a'.repeat(301) },
      }),
    ).toThrow(InvalidListError);
  });

  it('changes only the goal', () => {
    const { changed }: TaskListUpdate = sprint14().update({
      sprint: { startDate: '2026-11-03', endDate: '2026-11-17', goal: 'Livrer le SSO.' },
    });

    expect(changed).toEqual(['sprint']);
  });

  it('drops the dates and the goal with sprint: null', () => {
    const { list, changed }: TaskListUpdate = sprint14().update({ sprint: null });

    expect(changed).toEqual(['sprint']);
    expect(list.snapshot.sprint).toBeNull();
    expect(list.snapshot.version).toBe(2);
  });

  it('keeps no goal when a list becomes a sprint without one', () => {
    const { list, changed }: TaskListUpdate = backlog().update({
      sprint: { startDate: '2026-11-03', endDate: '2026-11-17' },
    });

    expect(changed).toEqual(['sprint']);
    expect(list.snapshot.sprint).toEqual({
      startDate: '2026-11-03',
      endDate: '2026-11-17',
      goal: null,
    });
  });

  it('does not bring a dropped goal back when the list becomes a sprint again', () => {
    const asList: TaskList = sprint14().update({ sprint: null }).list;

    const { list }: TaskListUpdate = asList.update({
      sprint: { startDate: '2026-12-01', endDate: '2026-12-15' },
    });

    expect(list.snapshot.sprint?.goal).toBeNull();
  });

  it('refuses a last day before the first and leaves the list as it was', () => {
    const list: TaskList = sprint14();

    expect(() =>
      list.update({ sprint: { startDate: '2026-11-17', endDate: '2026-11-03' } }),
    ).toThrow(SprintDatesInvalidError);
    expect(list.snapshot).toEqual(sprintState());
  });

  it('allows a sprint of a single day', () => {
    const { list }: TaskListUpdate = sprint14().update({
      sprint: { startDate: '2026-11-10', endDate: '2026-11-10' },
    });

    expect(list.snapshot.sprint).toMatchObject({ startDate: '2026-11-10', endDate: '2026-11-10' });
  });

  it('refuses an impossible date as an invalid list', () => {
    expect(() =>
      sprint14().update({ sprint: { startDate: '2026-11-03', endDate: '2026-02-30' } }),
    ).toThrow(InvalidListError);
  });

  it('refuses the dates before applying the other members of the patch', () => {
    const list: TaskList = sprint14();

    expect(() =>
      list.update({
        name: 'Sprint 15',
        sprint: { startDate: '2026-11-17', endDate: '2026-11-03' },
      }),
    ).toThrow(SprintDatesInvalidError);
    expect(list.snapshot.name).toBe('Sprint 14');
  });
});

describe('TaskList.update: the switch "Accès de l’organisation" is a change of access', () => {
  it('turns the switch off with the next version, and reports it apart from the content', () => {
    const { list, changed, accessChanged }: TaskListUpdate = sprint14().update({
      organizationAccess: false,
    });

    expect(changed).toEqual([]);
    expect(accessChanged).toBe(true);
    expect(list.snapshot).toMatchObject({ organizationAccess: false, version: 2 });
  });

  it('takes one version for a patch that renames the list and turns its switch', () => {
    const { list, changed, accessChanged }: TaskListUpdate = sprint14().update({
      name: 'Sprint 15',
      organizationAccess: false,
    });

    expect(changed).toEqual(['name']);
    expect(accessChanged).toBe(true);
    expect(list.snapshot.version).toBe(2);
  });

  it('changes nothing when the switch is sent as it is', () => {
    const before: TaskList = sprint14();
    const update: TaskListUpdate = before.update({ organizationAccess: true });

    expect(update).toEqual({ list: before, changed: [], accessChanged: false });
  });
});

describe('TaskList.recordAccessChange: a change of the grants takes the next version', () => {
  it('adds one to the version and keeps everything else', () => {
    const list: TaskList = sprint14({ version: 5 }).recordAccessChange();

    expect(list.snapshot).toEqual(sprintState({ version: 6 }));
  });
});

/** Camille Martin, who archives Sprint 14 in the specs. */
const BY_CAMILLE: ListActor = { type: 'user', id: CAMILLE };

/** When the specs restore a list ("Sprint 13 est de retour dans Produit."). */
const RESTORED_AT: Date = new Date('2026-11-08T17:00:00Z');

/**
 * Restores Sprint 14 archived by Camille Martin on 3 November, at version 4.
 *
 * @param overrides - Fields to replace.
 * @returns The archived list.
 */
function archivedSprint14(overrides: Partial<TaskListState> = {}): TaskList {
  return sprint14({ archivedAt: ARCHIVED_AT, archivedBy: BY_CAMILLE, version: 4, ...overrides });
}

describe('TaskList.archive: an archive records when and by whom, at the next version', () => {
  it('archives a live list at the next version and keeps everything else', () => {
    const { list, changed }: TaskListArchiveChange = sprint14({ version: 3 }).archive(
      BY_CAMILLE,
      ARCHIVED_AT,
    );

    expect(changed).toBe(true);
    expect(list.snapshot).toEqual(
      sprintState({ archivedAt: ARCHIVED_AT, archivedBy: BY_CAMILLE, version: 4 }),
    );
  });

  it('does not change the list it was called on', () => {
    const live: TaskList = sprint14();

    live.archive(BY_CAMILLE, ARCHIVED_AT);

    expect(live.snapshot).toEqual(sprintState());
  });

  it('keeps when a list came back before, which an archive does not clear', () => {
    const { list }: TaskListArchiveChange = sprint14({ restoredAt: RESTORED_AT }).archive(
      BY_CAMILLE,
      ARCHIVED_AT,
    );

    expect(list.snapshot.restoredAt).toEqual(RESTORED_AT);
  });

  it('keeps an archived list, its archive and its version: archiving again changes nothing', () => {
    const archived: TaskList = archivedSprint14();

    const change: TaskListArchiveChange = archived.archive(
      { type: 'user', id: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b33' },
      RESTORED_AT,
    );

    expect(change.changed).toBe(false);
    expect(change.list).toBe(archived);
    expect(change.list.snapshot).toMatchObject({
      archivedAt: ARCHIVED_AT,
      archivedBy: BY_CAMILLE,
      version: 4,
    });
  });

  it.each<[string, ListActor]>([
    ['an unknown type', { type: 'robot', id: CAMILLE } as unknown as ListActor],
    ['an empty id', { type: 'user', id: '' }],
  ])('refuses an actor with %s', (_why: string, by: ListActor) => {
    expect(() => sprint14().archive(by, ARCHIVED_AT)).toThrow(InvalidListError);
  });

  it('refuses an invalid instant', () => {
    expect(() => sprint14().archive(BY_CAMILLE, new Date(Number.NaN))).toThrow(InvalidListError);
  });
});

describe('TaskList.unarchive: a restoration puts the list back at the end of its space', () => {
  it('clears the archive, records when it came back and takes the next version', () => {
    const { list, changed }: TaskListArchiveChange = archivedSprint14().unarchive(RESTORED_AT);

    expect(changed).toBe(true);
    expect(list.snapshot).toEqual(sprintState({ restoredAt: RESTORED_AT, version: 5 }));
  });

  it('keeps a live list and its version: restoring it changes nothing', () => {
    const live: TaskList = sprint14({ version: 2 });

    const change: TaskListArchiveChange = live.unarchive(RESTORED_AT);

    expect(change.changed).toBe(false);
    expect(change.list).toBe(live);
    expect(change.list.snapshot.restoredAt).toBeNull();
  });

  it('refuses an invalid instant', () => {
    expect(() => archivedSprint14().unarchive(new Date(Number.NaN))).toThrow(InvalidListError);
  });

  it('archives a restored list again with a new archive', () => {
    const restored: TaskList = archivedSprint14().unarchive(RESTORED_AT).list;
    const later: Date = new Date('2026-11-10T08:00:00Z');

    const { list }: TaskListArchiveChange = restored.archive(BY_CAMILLE, later);

    expect(list.snapshot).toMatchObject({ archivedAt: later, restoredAt: RESTORED_AT, version: 6 });
  });
});

describe('TaskList: an archived list still changes', () => {
  it('renames an archived list and keeps its archive', () => {
    const { list, changed }: TaskListUpdate = archivedSprint14().update({ name: 'Sprint 13' });

    expect(changed).toEqual(['name']);
    expect(list.snapshot).toMatchObject({
      name: 'Sprint 13',
      archivedAt: ARCHIVED_AT,
      archivedBy: BY_CAMILLE,
      version: 5,
    });
  });

  it('takes the next version for a change of the grants of an archived list', () => {
    expect(archivedSprint14().recordAccessChange().snapshot).toMatchObject({
      archivedAt: ARCHIVED_AT,
      version: 5,
    });
  });
});

describe('TaskList.restore: a stored archive is whole', () => {
  it('restores an archived list unchanged', () => {
    expect(archivedSprint14().snapshot).toEqual(
      sprintState({ archivedAt: ARCHIVED_AT, archivedBy: BY_CAMILLE, version: 4 }),
    );
  });

  it('refuses an archive with an instant and no actor, or an actor and no instant', () => {
    expect(() => sprint14({ archivedAt: ARCHIVED_AT, archivedBy: null })).toThrow(InvalidListError);
    expect(() => sprint14({ archivedAt: null, archivedBy: BY_CAMILLE })).toThrow(InvalidListError);
  });

  it('refuses a stored actor of an unknown type or with an empty id', () => {
    expect(() =>
      sprint14({
        archivedAt: ARCHIVED_AT,
        archivedBy: { type: 'robot', id: CAMILLE } as unknown as ListActor,
      }),
    ).toThrow(InvalidListError);
    expect(() =>
      sprint14({ archivedAt: ARCHIVED_AT, archivedBy: { type: 'user', id: '' } }),
    ).toThrow(InvalidListError);
  });

  it('refuses an invalid instant of the archive or of the restoration', () => {
    expect(() => sprint14({ archivedAt: new Date(Number.NaN), archivedBy: BY_CAMILLE })).toThrow(
      InvalidListError,
    );
    expect(() => sprint14({ restoredAt: new Date(Number.NaN) })).toThrow(InvalidListError);
  });
});

/** Inès Robert, who deletes the space "Produit", as the actor of the tombstones of its lists. */
const BY_INES: ListActor = { type: 'user', id: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b31' };

/**
 * Restores Sprint 14 deleted by Camille Martin, at version 5.
 *
 * @param overrides - Fields to replace.
 * @returns The tombstone.
 */
function deletedSprint14(overrides: Partial<TaskListState> = {}): TaskList {
  return sprint14({ deletedAt: DELETED_AT, deletedBy: BY_CAMILLE, version: 5, ...overrides });
}

describe('TaskList.delete: a deletion on its own records when and by whom, at the next version', () => {
  it('makes a tombstone of a live list at the next version and keeps everything else', () => {
    const deleted: TaskList = sprint14({ version: 4 }).delete(BY_CAMILLE, DELETED_AT);

    expect(deleted.isDeleted).toBe(true);
    expect(deleted.snapshot).toEqual(
      sprintState({ deletedAt: DELETED_AT, deletedBy: BY_CAMILLE, version: 5 }),
    );
  });

  it('deletes an archived list and keeps its archive in the tombstone', () => {
    const deleted: TaskList = archivedSprint14().delete(BY_CAMILLE, DELETED_AT);

    expect(deleted.snapshot).toMatchObject({
      archivedAt: ARCHIVED_AT,
      deletedAt: DELETED_AT,
      version: 5,
    });
  });

  it('refuses to delete a deleted list again', () => {
    expect(() => deletedSprint14().delete(BY_CAMILLE, DELETED_AT)).toThrow(InvalidListError);
  });

  it('refuses an invalid actor or instant', () => {
    expect(() => sprint14().delete({ type: 'user', id: '' }, DELETED_AT)).toThrow(InvalidListError);
    expect(() => sprint14().delete(BY_CAMILLE, new Date(Number.NaN))).toThrow(InvalidListError);
  });
});

describe('TaskList.deleteWithSpace: a list deleted with its space keeps its version', () => {
  it('takes the instant and the actor of the space, at the same version', () => {
    const deleted: TaskList = sprint14({ version: 4 }).deleteWithSpace(BY_INES, DELETED_AT);

    expect(deleted.snapshot).toEqual(
      sprintState({ deletedAt: DELETED_AT, deletedBy: BY_INES, version: 4 }),
    );
  });

  it('keeps the tombstone of a list deleted on its own before: the same instance', () => {
    const deleted: TaskList = deletedSprint14();

    expect(deleted.deleteWithSpace(BY_INES, new Date('2026-11-10T08:00:00Z'))).toBe(deleted);
  });

  it('refuses an invalid actor or instant', () => {
    expect(() => sprint14().deleteWithSpace({ type: 'user', id: '' }, DELETED_AT)).toThrow(
      InvalidListError,
    );
    expect(() => sprint14().deleteWithSpace(BY_INES, new Date(Number.NaN))).toThrow(
      InvalidListError,
    );
  });
});

describe('TaskList.restoreFromTrash: a deleted list comes back live at the end of its space', () => {
  it('clears the tombstone, records when it came back and takes the next version', () => {
    const back: TaskList = deletedSprint14().restoreFromTrash(RESTORED_FROM_TRASH_AT);

    expect(back.isDeleted).toBe(false);
    expect(back.snapshot).toEqual(sprintState({ restoredAt: RESTORED_FROM_TRASH_AT, version: 6 }));
  });

  it('brings back live a list archived before its deletion, its archive cleared', () => {
    const back: TaskList = deletedSprint14({
      archivedAt: ARCHIVED_AT,
      archivedBy: BY_CAMILLE,
    }).restoreFromTrash(RESTORED_FROM_TRASH_AT);

    expect(back.snapshot).toMatchObject({
      archivedAt: null,
      archivedBy: null,
      deletedAt: null,
      restoredAt: RESTORED_FROM_TRASH_AT,
    });
  });

  it('brings back a list deleted with its space at the version after the one it kept', () => {
    const back: TaskList = sprint14({ version: 1 })
      .deleteWithSpace(BY_INES, DELETED_AT)
      .restoreFromTrash(RESTORED_FROM_TRASH_AT);

    expect(back.snapshot.version).toBe(2);
  });

  it('refuses a live list', () => {
    expect(() => sprint14().restoreFromTrash(RESTORED_FROM_TRASH_AT)).toThrow(InvalidListError);
  });

  it('refuses an invalid instant', () => {
    expect(() => deletedSprint14().restoreFromTrash(new Date(Number.NaN))).toThrow(
      InvalidListError,
    );
  });
});

describe('TaskList.restore: a stored tombstone is whole', () => {
  it('restores a deleted list unchanged', () => {
    expect(deletedSprint14().snapshot).toEqual(
      sprintState({ deletedAt: DELETED_AT, deletedBy: BY_CAMILLE, version: 5 }),
    );
  });

  it('refuses a deletion with an instant and no actor, or an actor and no instant', () => {
    expect(() => sprint14({ deletedAt: DELETED_AT })).toThrow(InvalidListError);
    expect(() => sprint14({ deletedBy: BY_CAMILLE })).toThrow(InvalidListError);
  });

  it('refuses a stored actor of an unknown type, or an invalid instant', () => {
    expect(() =>
      sprint14({
        deletedAt: DELETED_AT,
        deletedBy: { type: 'robot', id: CAMILLE } as unknown as ListActor,
      }),
    ).toThrow(InvalidListError);
    expect(() => sprint14({ deletedAt: new Date(Number.NaN), deletedBy: BY_CAMILLE })).toThrow(
      InvalidListError,
    );
  });
});
