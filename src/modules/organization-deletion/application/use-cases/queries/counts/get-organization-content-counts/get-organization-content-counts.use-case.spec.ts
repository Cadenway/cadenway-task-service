import { describe, expect, it, vi } from 'vitest';

import type { OrganizationContentCounts } from '../../../../models/counts/organization-content-counts.model.js';
import { OrganizationCountsRefusal } from '../../../../models/counts/organization-counts-refusal.model.js';
import type { OrganizationContentCounter } from '../../../../ports/outbound/persistence/counts/organization-content-counter.port.js';
import { atelierNord } from '../../../organization-deletion.fixture.js';
import { GetOrganizationContentCounts } from './get-organization-content-counts.use-case.js';

const camille = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30';

function counts(role: 'owner' | 'admin' | 'member' | 'guest' | null) {
  const count = vi.fn((): Promise<OrganizationContentCounts> =>
    Promise.resolve({ spaces: 6, tasks: 1284 }),
  );
  const counter: OrganizationContentCounter = {
    read: (work) => work(count),
  };
  const members = { find: vi.fn(() => Promise.resolve(role === null ? null : { role })) };
  return { count, members, useCase: new GetOrganizationContentCounts(counter, members) };
}

describe('GetOrganizationContentCounts', () => {
  it('counts for the owner of the copy of the memberships', async () => {
    const { useCase, members } = counts('owner');

    await expect(
      useCase.execute({ organizationId: atelierNord, actorUserId: camille }),
    ).resolves.toEqual({ spaces: 6, tasks: 1284 });
    expect(members.find).toHaveBeenCalledWith(atelierNord, camille);
  });

  it.each(['admin', 'member', 'guest'] as const)('refuses an %s without counting', async (role) => {
    const { useCase, count } = counts(role);

    await expect(
      useCase.execute({ organizationId: atelierNord, actorUserId: camille }),
    ).rejects.toEqual(new OrganizationCountsRefusal('role-forbidden'));
    expect(count).not.toHaveBeenCalled();
  });

  it('refuses an actor the copy does not hold as a member', async () => {
    const { useCase } = counts(null);

    await expect(
      useCase.execute({ organizationId: atelierNord, actorUserId: camille }),
    ).rejects.toMatchObject({ reason: 'organization-not-found' });
  });
});
