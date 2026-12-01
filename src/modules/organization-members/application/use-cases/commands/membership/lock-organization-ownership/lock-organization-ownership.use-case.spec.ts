import { describe, expect, it } from 'vitest';

import { ATELIER_NORD, InMemoryMemberships } from '../../../memberships.fixture.js';
import { LockOrganizationOwnership } from './lock-organization-ownership.use-case.js';

describe('LockOrganizationOwnership: the caller takes the ownership lock of its organization', () => {
  it('takes the lock of the organization of the input, in the transaction it joins', async () => {
    const store = new InMemoryMemberships();

    await new LockOrganizationOwnership(store).execute({ organizationId: ATELIER_NORD });

    expect(store.ownershipLocks).toEqual([ATELIER_NORD]);
  });
});
