import { describe, expect, it } from 'vitest';

import { CleanUpStepError } from '../../../../models/clean-up/clean-up-step-error.model.js';
import type { GrantRemovalBatch } from '../../../../models/clean-up/grant-removal-batch.model.js';
import type { RequestDropBatch } from '../../../../models/clean-up/request-drop-batch.model.js';
import type { SpaceHandoverBatch } from '../../../../models/clean-up/space-handover-batch.model.js';
import type { TaskUnassignmentBatch } from '../../../../models/clean-up/task-unassignment-batch.model.js';
import type { OwnerHandoverTrigger } from '../../../../models/clean-up/owner-handover-trigger.model.js';
import type { WatcherOverrideRemovalBatch } from '../../../../models/clean-up/watcher-override-removal-batch.model.js';
import type { MemberEventStore } from '../../../../models/transactions/member-event-store.model.js';
import type { MemberAccessRequests } from '../../../../ports/outbound/access-requests/access-request/member-access-requests.port.js';
import type { MemberFavorites } from '../../../../ports/outbound/favorites/member/member-favorites.port.js';
import type { MemberGrants } from '../../../../ports/outbound/spaces/access/member-grants.port.js';
import type { PrivateSpaceHandover } from '../../../../ports/outbound/spaces/space/private-space-handover.port.js';
import type { TaskAssignments } from '../../../../ports/outbound/tasks/assignee/task-assignments.port.js';
import type { MemberEventUnitOfWork } from '../../../../ports/outbound/transactions/membership/member-event-unit-of-work.port.js';
import { CleanUpRemovedMember } from './clean-up-removed-member.use-case.js';

/** Organization "Atelier Nord", as the job carries it. */
const ATELIER_NORD: string = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';

/** Account of Hugo Dubois (HD), who left Atelier Nord. */
const HUGO: string = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b32';

/** The clean-up of Hugo Dubois. */
const input = { organizationId: ATELIER_NORD, userId: HUGO } as const;

/** What a run finds when nothing is left. */
const NOTHING = {
  spacesHandedOver: 0,
  spacesAwaitingOwner: 0,
  grantsRemoved: 0,
  requestsDropped: 0,
  tasksUnassigned: 0,
  watcherOverridesRemoved: 0,
  batches: 0,
} as const;

/** The scripted answers of the cleanup steps. */
interface Scripts {
  // #region Properties
  /** An injected favorite cleanup failure. */
  readonly favorites?: Error;

  /** The answers of the handover of the spaces. */
  readonly spaces?: readonly (SpaceHandoverBatch | Error)[];

  /** The answers of the removal of the grants. */
  readonly grants?: readonly (GrantRemovalBatch | Error)[];

  /** The answers of the dropping of the access requests. */
  readonly requests?: readonly (RequestDropBatch | Error)[];

  /** The answers of the unassignment from the tasks. */
  readonly tasks?: readonly (TaskUnassignmentBatch | Error)[];

  /** The answers of the removal of explicit watcher overrides. */
  readonly watchers?: readonly (WatcherOverrideRemovalBatch | Error)[];

  /** Whether the calls also record the transactions of the spaces batches and their jobs. */
  readonly transactions?: boolean;
  // #endregion
}

/** Ports that answer from scripted batches and record what they were asked, in order. */
interface Scripted {
  // #region Properties
  /** The calls, in order. */
  readonly calls: string[];

  /** The use case wired on the ports. */
  readonly useCase: CleanUpRemovedMember;
  // #endregion
}

/**
 * Wires the use case on scripted ports: each call takes the next answer, then `none-left`. An
 * `Error` in a script is thrown by that call.
 *
 * @param scripts - The answers of each step.
 * @param onCall - Run at each call, with its name, before it answers.
 * @returns The calls and the use case.
 */
function scripted(scripts: Scripts, onCall: (call: string) => void = () => undefined): Scripted {
  const calls: string[] = [];
  const spaceAnswers = [...(scripts.spaces ?? [])];
  const grantAnswers = [...(scripts.grants ?? [])];
  const requestAnswers = [...(scripts.requests ?? [])];
  const taskAnswers = [...(scripts.tasks ?? [])];
  const watcherAnswers = [...(scripts.watchers ?? [])];
  const next = <TBatch>(answers: (TBatch | Error)[], fallback: TBatch): Promise<TBatch> => {
    const answer: TBatch | Error = answers.shift() ?? fallback;
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  };
  const record = (call: string): void => {
    calls.push(call);
    onCall(call);
  };
  const spaces: PrivateSpaceHandover = {
    handOverBatch: (organizationId: string, formerOwnerUserId: string) => {
      record(`spaces:${organizationId}:${formerOwnerUserId}`);
      return next<SpaceHandoverBatch>(spaceAnswers, { outcome: 'none-left' });
    },
    handOverAwaiting: () => Promise.reject(new Error('Not part of the clean-up.')),
  };
  const grants: MemberGrants = {
    removeBatch: (organizationId: string, userId: string, memberId?: string) => {
      record(`grants:${organizationId}:${userId}${memberId === undefined ? '' : `:${memberId}`}`);
      return next<GrantRemovalBatch>(grantAnswers, { outcome: 'none-left' });
    },
  };
  const requests: MemberAccessRequests = {
    dropBatch: (organizationId: string, userId: string) => {
      record(`requests:${organizationId}:${userId}`);
      return next<RequestDropBatch>(requestAnswers, { outcome: 'none-left' });
    },
  };
  const assignments: TaskAssignments = {
    unassignBatch: (organizationId: string, userId: string, afterTaskId: string | null) => {
      record(`tasks:${organizationId}:${userId}:${afterTaskId ?? 'first'}`);
      return next<TaskUnassignmentBatch>(taskAnswers, { outcome: 'none-left' });
    },
    clearWatcherOverridesBatch: (
      organizationId: string,
      userId: string,
      afterTaskId: string | null,
    ) => {
      record(`watchers:${organizationId}:${userId}:${afterTaskId ?? 'first'}`);
      return next<WatcherOverrideRemovalBatch>(watcherAnswers, { outcome: 'none-left' });
    },
  };
  const favorites: MemberFavorites = {
    purge: (organizationId: string, userId: string) => {
      record(`favorites:${organizationId}:${userId}`);
      return scripts.favorites === undefined
        ? Promise.resolve()
        : Promise.reject(scripts.favorites);
    },
  };
  const trace = (call: string): void => {
    if (scripts.transactions === true) {
      calls.push(call);
    }
  };
  const store: MemberEventStore = {
    cleanUps: {
      enqueue: () => Promise.reject(new Error('Not part of the clean-up.')),
      enqueueOwnerHandover: (trigger: OwnerHandoverTrigger): Promise<void> => {
        trace(`ownerHandover:${trigger.kind}`);
        return Promise.resolve();
      },
    },
  };
  const unitOfWork: MemberEventUnitOfWork = {
    run: async <TResult>(work: (scope: MemberEventStore) => Promise<TResult>): Promise<TResult> => {
      trace('begin');
      try {
        const result: TResult = await work(store);
        trace('commit');
        return result;
      } catch (error: unknown) {
        trace('rollback');
        throw error;
      }
    },
  };
  return {
    calls,
    useCase: new CleanUpRemovedMember(unitOfWork, spaces, grants, requests, assignments, favorites),
  };
}

/**
 * The step of each call, in order.
 *
 * @param calls - The calls.
 * @returns Their steps.
 */
function stepsOf(calls: readonly string[]): string[] {
  return calls.map((call) => call.split(':')[0] ?? '');
}

describe('CleanUpRemovedMember: spaces, then grants, then access requests, then tasks, batch after batch', () => {
  it('runs every step until a batch finds none, then the tasks after the last id of each batch', async () => {
    const { calls, useCase } = scripted({
      spaces: [
        { outcome: 'handed-over', handedOver: 100, awaitingOwner: 0 },
        { outcome: 'handed-over', handedOver: 20, awaitingOwner: 0 },
      ],
      grants: [
        { outcome: 'removed', removed: 100 },
        { outcome: 'removed', removed: 3 },
      ],
      requests: [{ outcome: 'dropped', dropped: 7 }],
      tasks: [
        { outcome: 'unassigned', unassigned: 500, lastTaskId: 'task-500' },
        { outcome: 'unassigned', unassigned: 200, lastTaskId: 'task-700' },
      ],
      watchers: [
        { outcome: 'removed', removed: 500, lastTaskId: 'task-550' },
        { outcome: 'removed', removed: 3, lastTaskId: 'task-553' },
      ],
    });

    const output = await useCase.execute(input);

    expect(output).toEqual({
      outcome: 'completed',
      spacesHandedOver: 120,
      spacesAwaitingOwner: 0,
      grantsRemoved: 103,
      requestsDropped: 7,
      tasksUnassigned: 700,
      watcherOverridesRemoved: 503,
      batches: 9,
    });
    expect(calls).toEqual([
      `spaces:${ATELIER_NORD}:${HUGO}`,
      `spaces:${ATELIER_NORD}:${HUGO}`,
      `spaces:${ATELIER_NORD}:${HUGO}`,
      `favorites:${ATELIER_NORD}:${HUGO}`,
      `grants:${ATELIER_NORD}:${HUGO}`,
      `grants:${ATELIER_NORD}:${HUGO}`,
      `grants:${ATELIER_NORD}:${HUGO}`,
      `requests:${ATELIER_NORD}:${HUGO}`,
      `requests:${ATELIER_NORD}:${HUGO}`,
      `tasks:${ATELIER_NORD}:${HUGO}:first`,
      `tasks:${ATELIER_NORD}:${HUGO}:task-500`,
      `tasks:${ATELIER_NORD}:${HUGO}:task-700`,
      `watchers:${ATELIER_NORD}:${HUGO}:first`,
      `watchers:${ATELIER_NORD}:${HUGO}:task-550`,
      `watchers:${ATELIER_NORD}:${HUGO}:task-553`,
    ]);
  });

  it('removes the grants after the handover of the spaces and before the access requests and the tasks', async () => {
    const { calls, useCase } = scripted({
      spaces: [{ outcome: 'handed-over', handedOver: 1, awaitingOwner: 0 }],
      grants: [{ outcome: 'removed', removed: 1 }],
      requests: [{ outcome: 'dropped', dropped: 1 }],
      tasks: [{ outcome: 'unassigned', unassigned: 1, lastTaskId: 'task-1' }],
    });

    await useCase.execute(input);

    expect([...new Set(stepsOf(calls))]).toEqual([
      'spaces',
      'favorites',
      'grants',
      'requests',
      'tasks',
      'watchers',
    ]);
  });

  it('goes on after a short batch, and stops only on an empty one', async () => {
    const { calls, useCase } = scripted({
      spaces: [{ outcome: 'handed-over', handedOver: 3, awaitingOwner: 0 }],
      grants: [
        { outcome: 'removed', removed: 0 },
        { outcome: 'removed', removed: 2 },
      ],
      requests: [{ outcome: 'dropped', dropped: 0 }],
      tasks: [
        { outcome: 'unassigned', unassigned: 0, lastTaskId: 'task-1' },
        { outcome: 'unassigned', unassigned: 2, lastTaskId: 'task-3' },
      ],
    });

    const output = await useCase.execute(input);

    expect(output.outcome).toBe('completed');
    expect(stepsOf(calls)).toEqual([
      'spaces',
      'spaces',
      'favorites',
      'grants',
      'grants',
      'grants',
      'requests',
      'requests',
      'tasks',
      'tasks',
      'tasks',
      'watchers',
    ]);
  });

  it('counts the spaces left awaiting an owner while the copy holds none', async () => {
    const { useCase } = scripted({
      spaces: [{ outcome: 'handed-over', handedOver: 0, awaitingOwner: 2 }],
    });

    const output = await useCase.execute(input);

    expect(output).toEqual({
      ...NOTHING,
      outcome: 'completed',
      spacesAwaitingOwner: 2,
      batches: 1,
    });
  });

  it('enqueues an owner-handover job in the transaction of each batch that leaves spaces awaiting an owner, and only then', async () => {
    const { calls, useCase } = scripted({
      transactions: true,
      spaces: [
        { outcome: 'handed-over', handedOver: 3, awaitingOwner: 0 },
        { outcome: 'handed-over', handedOver: 0, awaitingOwner: 2 },
      ],
    });

    await useCase.execute(input);

    expect(calls.slice(0, 11)).toEqual([
      'begin',
      `spaces:${ATELIER_NORD}:${HUGO}`,
      'commit',
      'begin',
      `spaces:${ATELIER_NORD}:${HUGO}`,
      'ownerHandover:awaiting',
      'commit',
      'begin',
      `spaces:${ATELIER_NORD}:${HUGO}`,
      'commit',
      `favorites:${ATELIER_NORD}:${HUGO}`,
    ]);
  });

  it('rolls the owner-handover job back with the batch when the batch fails', async () => {
    const failure = new Error('lock timeout');
    const { calls, useCase } = scripted({ transactions: true, spaces: [failure] });

    await expect(useCase.execute(input)).rejects.toBeInstanceOf(CleanUpStepError);

    expect(calls).toEqual(['begin', `spaces:${ATELIER_NORD}:${HUGO}`, 'rollback']);
  });

  it('finds nothing to do when nothing is left, so a job run again is harmless', async () => {
    const { calls, useCase } = scripted({});

    const output = await useCase.execute(input);

    expect(output).toEqual({ ...NOTHING, outcome: 'completed' });
    expect(calls).toEqual([
      `spaces:${ATELIER_NORD}:${HUGO}`,
      `favorites:${ATELIER_NORD}:${HUGO}`,
      `grants:${ATELIER_NORD}:${HUGO}`,
      `requests:${ATELIER_NORD}:${HUGO}`,
      `tasks:${ATELIER_NORD}:${HUGO}:first`,
      `watchers:${ATELIER_NORD}:${HUGO}:first`,
    ]);
  });
});

describe('CleanUpRemovedMember: the job stops for good once the person is a member again', () => {
  it('passes the removed membership identity to every grant batch', async () => {
    const { calls, useCase } = scripted({ grants: [{ outcome: 'removed', removed: 1 }] });

    await useCase.execute({ ...input, memberId: 'removed-membership' });

    expect(calls.filter((call) => call.startsWith('grants:'))).toEqual([
      `grants:${ATELIER_NORD}:${HUGO}:removed-membership`,
      `grants:${ATELIER_NORD}:${HUGO}:removed-membership`,
    ]);
  });

  it('removes obsolete grants after a rejoin without touching requests or tasks', async () => {
    const { calls, useCase } = scripted({
      spaces: [
        { outcome: 'handed-over', handedOver: 100, awaitingOwner: 0 },
        { outcome: 'member-again' },
      ],
      grants: [{ outcome: 'removed', removed: 1 }],
      tasks: [{ outcome: 'unassigned', unassigned: 1, lastTaskId: 'task-1' }],
    });

    const output = await useCase.execute(input);

    expect(output).toEqual({
      ...NOTHING,
      outcome: 'member-again',
      spacesHandedOver: 100,
      grantsRemoved: 1,
      batches: 2,
    });
    expect(stepsOf(calls)).toEqual(['spaces', 'spaces', 'grants', 'grants']);
  });

  it('stops at a grant batch that finds the account a member again, before the requests and tasks', async () => {
    const { calls, useCase } = scripted({
      grants: [{ outcome: 'removed', removed: 100 }, { outcome: 'member-again' }],
      requests: [{ outcome: 'dropped', dropped: 1 }],
    });

    const output = await useCase.execute(input);

    expect(output).toEqual({
      ...NOTHING,
      outcome: 'member-again',
      grantsRemoved: 100,
      batches: 1,
    });
    expect(stepsOf(calls)).toEqual(['spaces', 'favorites', 'grants', 'grants']);
  });

  it('stops at a request batch that finds the account a member again, before the tasks', async () => {
    const { calls, useCase } = scripted({
      requests: [{ outcome: 'dropped', dropped: 500 }, { outcome: 'member-again' }],
      tasks: [{ outcome: 'unassigned', unassigned: 1, lastTaskId: 'task-1' }],
    });

    const output = await useCase.execute(input);

    expect(output).toEqual({
      ...NOTHING,
      outcome: 'member-again',
      requestsDropped: 500,
      batches: 1,
    });
    expect(stepsOf(calls)).toEqual(['spaces', 'favorites', 'grants', 'requests', 'requests']);
  });

  it('keeps the task batches committed before a re-join and asks for no more', async () => {
    const { calls, useCase } = scripted({
      tasks: [
        { outcome: 'unassigned', unassigned: 500, lastTaskId: 'task-500' },
        { outcome: 'member-again' },
      ],
    });

    const output = await useCase.execute(input);

    expect(output).toMatchObject({ outcome: 'member-again', tasksUnassigned: 500, batches: 1 });
    expect(calls.filter((call) => call.startsWith('tasks'))).toHaveLength(2);
    expect(stepsOf(calls)).not.toContain('watchers');
  });

  it('preserves the remaining overrides when the member rejoins between watcher batches', async () => {
    const { calls, useCase } = scripted({
      watchers: [
        { outcome: 'removed', removed: 500, lastTaskId: 'task-500' },
        { outcome: 'member-again' },
        { outcome: 'removed', removed: 1, lastTaskId: 'task-501' },
      ],
    });

    await expect(useCase.execute(input)).resolves.toMatchObject({
      outcome: 'member-again',
      watcherOverridesRemoved: 500,
      batches: 1,
    });
    expect(calls.filter((call) => call.startsWith('watchers'))).toEqual([
      `watchers:${ATELIER_NORD}:${HUGO}:first`,
      `watchers:${ATELIER_NORD}:${HUGO}:task-500`,
    ]);
  });
});

describe('CleanUpRemovedMember: a failed batch fails the attempt, says where, and the next one resumes', () => {
  it('retries favorite cleanup after a failure without starting later steps', async () => {
    const failure = new Error('favorite cleanup failed');
    const { calls, useCase } = scripted({ favorites: failure });

    await expect(useCase.execute(input)).rejects.toMatchObject({
      step: 'favorites',
      batches: 0,
      cause: failure,
    });
    expect(stepsOf(calls)).toEqual(['spaces', 'favorites']);
  });

  it('rejects with the step, the batches committed and the cause, and asks for nothing after it', async () => {
    const failure = new Error('lock timeout');
    const { calls, useCase } = scripted({
      spaces: [{ outcome: 'handed-over', handedOver: 100, awaitingOwner: 0 }, failure],
    });

    const rejection: unknown = await useCase.execute(input).catch((error: unknown) => error);

    expect(rejection).toBeInstanceOf(CleanUpStepError);
    expect(rejection).toMatchObject({
      step: 'spaces',
      batches: 1,
      cause: failure,
      message: 'spaces batch failed after 1 committed batches: lock timeout',
    });
    expect(calls).toHaveLength(2);
  });

  it('names the grants step after two committed batches, and drops no request', async () => {
    const failure = new Error('statement timeout');
    const { calls, useCase } = scripted({
      spaces: [{ outcome: 'handed-over', handedOver: 3, awaitingOwner: 0 }],
      grants: [{ outcome: 'removed', removed: 100 }, failure],
    });

    await expect(useCase.execute(input)).rejects.toThrow(
      'grants batch failed after 2 committed batches: statement timeout',
    );
    expect(stepsOf(calls)).toEqual(['spaces', 'spaces', 'favorites', 'grants', 'grants']);
  });

  it('names the requests step, and unassigns no task', async () => {
    const failure = new Error('statement timeout');
    const { calls, useCase } = scripted({ requests: [failure] });

    await expect(useCase.execute(input)).rejects.toThrow(
      expect.objectContaining({ step: 'requests', batches: 0 }) as CleanUpStepError,
    );
    expect(stepsOf(calls)).toEqual(['spaces', 'favorites', 'grants', 'requests']);
  });

  it('names the tasks step with the batches before it', async () => {
    const failure = new Error('statement timeout');
    const { useCase } = scripted({
      tasks: [{ outcome: 'unassigned', unassigned: 500, lastTaskId: 'task-500' }, failure],
    });

    await expect(useCase.execute(input)).rejects.toThrow(
      expect.objectContaining({ step: 'tasks', batches: 1, cause: failure }) as CleanUpStepError,
    );
  });

  it('keeps the reason of an aborted signal as it is', async () => {
    const attempt = new AbortController();
    const reason = new Error('The attempt expired.');
    attempt.abort(reason);
    const { useCase } = scripted({});

    const rejection: unknown = await useCase
      .execute({ ...input, signal: attempt.signal })
      .catch((error: unknown) => error);

    expect(rejection).toBe(reason);
  });

  it('starts the tasks of a new attempt again from the first batch', async () => {
    const failure = new Error('statement timeout');
    const { calls, useCase } = scripted({
      tasks: [{ outcome: 'unassigned', unassigned: 500, lastTaskId: 'task-500' }, failure],
    });
    await expect(useCase.execute(input)).rejects.toThrow(CleanUpStepError);

    await useCase.execute(input);

    expect(calls.filter((call) => call.startsWith('tasks')).at(2)).toBe(
      `tasks:${ATELIER_NORD}:${HUGO}:first`,
    );
  });
});

describe('CleanUpRemovedMember: no batch starts once the signal of the attempt aborted', () => {
  it('rejects with the reason before the first batch of an attempt already aborted', async () => {
    const attempt = new AbortController();
    attempt.abort(new Error('The attempt expired.'));
    const { calls, useCase } = scripted({});

    await expect(useCase.execute({ ...input, signal: attempt.signal })).rejects.toThrow(
      'The attempt expired.',
    );
    expect(calls).toEqual([]);
  });

  it('keeps the batches committed before the abort and starts no other, of any step', async () => {
    const attempt = new AbortController();
    const { calls, useCase } = scripted(
      {
        spaces: [{ outcome: 'handed-over', handedOver: 100, awaitingOwner: 0 }],
        grants: [{ outcome: 'removed', removed: 100 }],
        tasks: [{ outcome: 'unassigned', unassigned: 500, lastTaskId: 'task-500' }],
      },
      (call) => {
        if (call.startsWith('grants')) {
          attempt.abort(new Error('The attempt expired.'));
        }
      },
    );

    await expect(useCase.execute({ ...input, signal: attempt.signal })).rejects.toThrow(
      'The attempt expired.',
    );
    expect(stepsOf(calls)).toEqual(['spaces', 'spaces', 'favorites', 'grants']);
  });
});
