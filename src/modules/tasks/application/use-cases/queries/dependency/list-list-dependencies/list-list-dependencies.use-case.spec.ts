import { describe, expect, it, vi } from 'vitest';

import type { ReadOptions } from '../../../../models/transactions/read-options.model.js';
import type { ReadonlyTasksStore } from '../../../../models/transactions/readonly-tasks-store.model.js';
import type { MemberDirectory } from '../../../../ports/outbound/members/membership/member-directory.port.js';
import type { SpaceDirectory } from '../../../../ports/outbound/spaces/space/space-directory.port.js';
import type { TasksUnitOfWork } from '../../../../ports/outbound/transactions/task/tasks-unit-of-work.port.js';
import { ListListDependencies } from './list-list-dependencies.use-case.js';

describe('ListListDependencies', () => {
  function setup(role: 'member' | null, visible: boolean) {
    const listForList = vi.fn().mockResolvedValue({
      items: [{ id: 'edge', blockerKey: 'CAD-482', blockedKey: 'CAD-483' }],
      next: { createdAt: new Date('2026-11-08T10:00:00Z'), id: 'edge' },
    });
    const reader = { dependencies: { listForList } } as unknown as ReadonlyTasksStore;
    const runReadOnly = vi.fn(
      async (read: (store: ReadonlyTasksStore) => Promise<unknown>, options?: ReadOptions) => {
        expect(options).toEqual({ snapshot: true });
        return read(reader);
      },
    );
    const work = { runReadOnly } as unknown as TasksUnitOfWork;
    const roleOf = vi.fn().mockResolvedValue(role);
    const members = { roleOf } as unknown as MemberDirectory;
    const findVisibleList = vi.fn().mockResolvedValue(visible ? {} : null);
    const spaces = { findVisibleList } as unknown as SpaceDirectory;
    return {
      useCase: new ListListDependencies(work, members, spaces),
      listForList,
      runReadOnly,
      roleOf,
      findVisibleList,
    };
  }

  const input = {
    organizationId: 'atelier-nord',
    actorUserId: 'camille',
    listId: 'sprint-14',
    after: { createdAt: new Date('2026-11-01T10:00:00Z'), id: 'previous-edge' },
    limit: 25,
  };

  it('reads one tenant-scoped page in the membership and list authorization snapshot', async () => {
    const { useCase, listForList, runReadOnly, roleOf, findVisibleList } = setup('member', true);
    const result = await useCase.execute(input);

    expect(roleOf).toHaveBeenCalledExactlyOnceWith('atelier-nord', 'camille', false);
    expect(findVisibleList).toHaveBeenCalledExactlyOnceWith(
      'atelier-nord',
      { userId: 'camille', role: 'member' },
      'sprint-14',
    );
    expect(runReadOnly).toHaveBeenCalledOnce();
    expect(runReadOnly.mock.calls[0]?.[1]).toEqual({ snapshot: true });
    expect(listForList).toHaveBeenCalledExactlyOnceWith(
      'atelier-nord',
      'sprint-14',
      input.after,
      25,
    );
    expect(result).toEqual({
      items: [{ id: 'edge', blockerKey: 'CAD-482', blockedKey: 'CAD-483' }],
      next: { createdAt: new Date('2026-11-08T10:00:00Z'), id: 'edge' },
    });
  });

  it('refuses an inaccessible list before reading edges', async () => {
    const { useCase, listForList } = setup('member', false);
    await expect(useCase.execute(input)).rejects.toMatchObject({
      refusal: { reason: 'list-not-found' },
    });
    expect(listForList).not.toHaveBeenCalled();
  });

  it('refuses a former member before checking list access', async () => {
    const { useCase, findVisibleList, listForList } = setup(null, true);
    await expect(useCase.execute(input)).rejects.toMatchObject({
      refusal: { reason: 'organization-not-found' },
    });
    expect(findVisibleList).not.toHaveBeenCalled();
    expect(listForList).not.toHaveBeenCalled();
  });
});
