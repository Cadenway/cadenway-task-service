import { describe, expect, it } from 'vitest';

import { JIRA_EXPORT } from '../../../../../domain/policies/parsing/import-sources.fixture.js';
import { ATELIER_NORD, CAMILLE, INES, ImportScenario } from '../../../imports.fixture.js';

async function queued(scenario: ImportScenario): Promise<string> {
  const importId = await scenario.ready('jira', JIRA_EXPORT);
  await scenario.start.execute({
    organizationId: ATELIER_NORD,
    actorUserId: CAMILLE,
    importId,
    expectedVersions: null,
    mapping: {
      statusMapping: [{ value: 'Closed', status: 'cancelled' }],
      memberMapping: [
        { value: '712020:cm', userId: CAMILLE },
        { value: '712020:ir', userId: INES },
      ],
    },
  });
  return importId;
}

const job = (importId: string, lastAttempt: boolean = false) => ({
  organizationId: ATELIER_NORD,
  importId,
  lastAttempt,
});

describe('RunImport', () => {
  it('writes the lists, tasks and comments, keeps the report and completes with its result', async () => {
    const scenario = new ImportScenario();
    const importId = await queued(scenario);
    await scenario.run.execute(job(importId));
    const done = scenario.work.stored(importId).snapshot;
    expect(scenario.writer.lists).toEqual([
      { name: 'Atelier Nord', importId },
      { name: 'Marketing', importId },
    ]);
    expect(scenario.writer.tasks.map((task) => [task.name, task.listId, task.parentIndex])).toEqual(
      [
        ['Refondre l’écran de connexion SSO', 'list-1', null],
        ['Ajouter le bouton Google', 'list-1', 0],
        ['Doublon du ticket SSO', 'list-1', null],
        ['Campagne de lancement', 'list-2', null],
      ],
    );
    expect(scenario.writer.comments).toHaveLength(2);
    expect(done).toMatchObject({ status: 'completed', progress: null });
    expect(done.result).toMatchObject({
      lists: [
        { listId: 'list-1', name: 'Atelier Nord' },
        { listId: 'list-2', name: 'Marketing' },
      ],
      tasksCreated: 3,
      subtasksCreated: 1,
      commentsCreated: 2,
      skippedCount: 1,
      adjustedCount: 1,
      issues: [
        { sourceRef: 'CAD-491', line: 5, outcome: 'skipped', code: 'name-missing', taskKey: null },
        {
          sourceRef: 'CAD-482',
          line: 2,
          outcome: 'adjusted',
          code: 'attachment-dropped',
          taskKey: 'PRO-4',
        },
      ],
      issuesOmitted: 0,
    });
    expect(scenario.work.reports.get(importId)?.map((entry) => entry.taskKey)).toEqual([
      'PRO-4',
      'PRO-5',
      'PRO-6',
      null,
      'PRO-7',
    ]);
    expect(scenario.work.jobs.at(-1)).toBe(`delete:${done.uploadId}`);
  });

  it('does not assign a mapped account that became a guest before the write', async () => {
    const scenario = new ImportScenario();
    const importId = await queued(scenario);
    scenario.members.roles.set(INES, 'guest');
    await scenario.run.execute(job(importId));
    expect(scenario.writer.tasks[2]?.assigneeIds).toEqual([]);
    expect(
      scenario.work.reports.get(importId)?.find((entry) => entry.sourceRef === 'CAD-490')?.code,
    ).toBe('member-no-longer-eligible');
  });

  it('fails without writing when the importer lost edit on the space', async () => {
    const scenario = new ImportScenario();
    const importId = await queued(scenario);
    scenario.spaces.role = 'view';
    await scenario.run.execute(job(importId));
    expect(scenario.work.stored(importId).snapshot).toMatchObject({
      status: 'failed',
      failure: 'space-unavailable',
    });
    expect(scenario.work.reports.size).toBe(0);
  });

  it('fails closed when the membership state cannot be read', async () => {
    const scenario = new ImportScenario();
    const importId = await queued(scenario);
    scenario.members.unavailable = true;
    await scenario.run.execute(job(importId));
    expect(scenario.work.stored(importId).snapshot).toMatchObject({
      status: 'failed',
      failure: 'membership-unavailable',
    });
    expect(scenario.writer.lists).toEqual([]);
  });

  it('rolls back the lists written when the space disappears during the write', async () => {
    const scenario = new ImportScenario();
    const importId = await queued(scenario);
    scenario.writer.spaceGone = true;
    await scenario.run.execute(job(importId));
    expect(scenario.work.stored(importId).snapshot.failure).toBe('space-unavailable');
  });

  it('stops without writing when the import was cancelled before its write', async () => {
    const scenario = new ImportScenario();
    const importId = await queued(scenario);
    await scenario.cancel.execute({
      organizationId: ATELIER_NORD,
      actorUserId: CAMILLE,
      importId,
      expectedVersions: null,
    });
    await scenario.run.execute(job(importId));
    expect(scenario.work.stored(importId).snapshot.status).toBe('cancelled');
    expect(scenario.writer.tasks).toEqual([]);
  });

  it('fails with file-missing, and retries a Storage error until the last attempt', async () => {
    const scenario = new ImportScenario();
    const importId = await queued(scenario);
    scenario.storage.failing = true;
    await expect(scenario.run.execute(job(importId))).rejects.toThrow(/Storage/u);
    expect(scenario.work.stored(importId).snapshot.status).toBe('running');
    await scenario.run.execute(job(importId, true));
    expect(scenario.work.stored(importId).snapshot.failure).toBe('internal-error');

    const other = new ImportScenario();
    const missing = await queued(other);
    other.storage.files.clear();
    await other.run.execute(job(missing));
    expect(other.work.stored(missing).snapshot.failure).toBe('file-missing');
  });

  it('fails with internal-error when the database fails before or after the storage read of the last attempt', async () => {
    const before = new ImportScenario();
    const first = await queued(before);
    before.work.failing.add(before.work.runs + 1);
    await before.run.execute(job(first, true));
    expect(before.work.stored(first).snapshot).toMatchObject({
      status: 'failed',
      failure: 'internal-error',
    });

    const after = new ImportScenario();
    const second = await queued(after);
    after.work.failing.add(after.work.runs + 3);
    await after.run.execute(job(second, true));
    expect(after.work.stored(second).snapshot).toMatchObject({
      status: 'failed',
      failure: 'internal-error',
    });
    expect(after.writer.tasks).toEqual([]);
    expect(after.work.reports.size).toBe(0);
  });
});
