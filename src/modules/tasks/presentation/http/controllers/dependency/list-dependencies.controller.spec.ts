import { ListListDependenciesInternalResponse } from '@cadenway/contracts/validators/internal/task-service';
import { runWithOrganizationContext } from '@cadenway/nest-common';
import { describe, expect, it, vi } from 'vitest';

import type { ListListDependencies } from '../../../../application/use-cases/queries/dependency/list-list-dependencies/list-list-dependencies.use-case.js';
import { ListDependenciesController } from './list-dependencies.controller.js';

const ORGANIZATION = '019a7000-1a2b-7c3d-8e4f-5a6b7c8d9e01';
const CAMILLE = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30';
const LIST = '019a7001-2b3c-7d4e-8f5a-6b7c8d9e0f12';
const EDGE = '019a7007-8b9c-7d0e-8f1a-2b3c4d5e6f01';

/** Executes a query in a verified member's organization context. */
function asMember<T>(actorUserId: string, work: () => Promise<T>): Promise<T> {
  return runWithOrganizationContext(
    {
      organizationId: ORGANIZATION,
      actor: { type: 'user', id: actorUserId },
      role: null,
      scopes: [],
    },
    work,
  );
}

describe('the list dependencies controller', () => {
  it('returns contract edges and a cursor scoped to the caller and list', async () => {
    const position = { createdAt: new Date('2026-11-03T09:00:00.000Z'), id: EDGE };
    const execute = vi.fn().mockResolvedValue({
      items: [{ id: EDGE, blockerKey: 'CAD-482', blockedKey: 'CAD-483', internalId: 'private' }],
      next: position,
    });
    const controller = new ListDependenciesController({
      execute,
    } as unknown as ListListDependencies);
    const first = await asMember(CAMILLE, () =>
      controller.list({ listId: LIST.toUpperCase() }, { limit: 1 }),
    );

    expect(first.items).toEqual([{ id: EDGE, blockerKey: 'CAD-482', blockedKey: 'CAD-483' }]);
    expect(ListListDependenciesInternalResponse.safeParse(first).success).toBe(true);
    expect(first.nextCursor).not.toBeNull();
    expect(execute).toHaveBeenLastCalledWith({
      organizationId: ORGANIZATION,
      actorUserId: CAMILLE,
      listId: LIST,
      after: null,
      limit: 1,
    });
    if (first.nextCursor === null) throw new Error('Expected next page');
    await asMember(CAMILLE, () =>
      controller.list({ listId: LIST }, { limit: 1, cursor: first.nextCursor ?? undefined }),
    );
    expect(execute).toHaveBeenLastCalledWith({
      organizationId: ORGANIZATION,
      actorUserId: CAMILLE,
      listId: LIST,
      after: position,
      limit: 1,
    });
    await expect(
      asMember('019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b31', () =>
        controller.list({ listId: LIST }, { limit: 1, cursor: first.nextCursor ?? undefined }),
      ),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      asMember(CAMILLE, () =>
        controller.list(
          { listId: '019a7001-2b3c-7d4e-8f5a-6b7c8d9e0f13' },
          { limit: 1, cursor: first.nextCursor ?? undefined },
        ),
      ),
    ).rejects.toMatchObject({ status: 400 });
  });
});
