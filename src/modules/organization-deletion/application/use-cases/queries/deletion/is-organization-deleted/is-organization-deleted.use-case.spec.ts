import { describe, expect, it } from 'vitest';

import { OrganizationDeletion } from '../../../../../domain/aggregates/deletion/organization-deletion.aggregate.js';
import { atelierNord, deletionMemory } from '../../../organization-deletion.fixture.js';
import { IsOrganizationIntakeStopped } from '../is-organization-intake-stopped/is-organization-intake-stopped.use-case.js';
import { IsOrganizationDeleted } from './is-organization-deleted.use-case.js';

describe('IsOrganizationDeleted and IsOrganizationIntakeStopped', () => {
  it('answer false for an organization no deletion event reached', async () => {
    const memory = deletionMemory();

    await expect(
      new IsOrganizationDeleted(memory.work).execute({ organizationId: atelierNord }),
    ).resolves.toBe(false);
    await expect(
      new IsOrganizationIntakeStopped(memory.work).execute({ organizationId: atelierNord }),
    ).resolves.toBe(false);
    expect(memory.transactions).toEqual(['tenant', 'tenant']);
    expect(memory.locks).toEqual([`shared:${atelierNord}`, `shared:${atelierNord}`]);
  });

  it('stop the intake during the grace period without a tombstone', async () => {
    const memory = deletionMemory();
    const [, scheduled] = OrganizationDeletion.initial(atelierNord).schedule(
      1,
      new Date('2027-01-31T10:00:00.000Z'),
    );
    memory.states.set(atelierNord, scheduled.snapshot);

    await expect(
      new IsOrganizationDeleted(memory.work).execute({ organizationId: atelierNord }),
    ).resolves.toBe(false);
    await expect(
      new IsOrganizationIntakeStopped(memory.work).execute({ organizationId: atelierNord }),
    ).resolves.toBe(true);
  });

  it('report the tombstone of a deleted organization', async () => {
    const memory = deletionMemory();
    const [, deleted] = OrganizationDeletion.initial(atelierNord).delete(2, new Date());
    memory.states.set(atelierNord, deleted.snapshot);

    await expect(
      new IsOrganizationDeleted(memory.work).execute({ organizationId: atelierNord }),
    ).resolves.toBe(true);
  });
});
