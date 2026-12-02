import { describe, expect, it } from 'vitest';

import type { OwnerHandoverTrigger } from '../../../../models/clean-up/owner-handover-trigger.model.js';
import type { MemberEventStore } from '../../../../models/transactions/member-event-store.model.js';
import type { MembershipCopy } from '../../../../ports/outbound/members/membership/membership-copy.port.js';
import type { DeletedOrganizations } from '../../../../ports/outbound/organizations/deletion/deleted-organizations.port.js';
import type { MemberEventUnitOfWork } from '../../../../ports/outbound/transactions/membership/member-event-unit-of-work.port.js';
import type { ApplyMemberEventInput } from '../apply-member-event/apply-member-event.input.js';
import type { ApplyOwnershipTransferInput } from './apply-ownership-transfer.input.js';
import { ApplyOwnershipTransfer } from './apply-ownership-transfer.use-case.js';

/** Organization "Atelier Nord". */
const ATELIER_NORD: string = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';

/** Camille Martin (CM), owner of Atelier Nord until the transfer. */
const CAMILLE = {
  memberId: '019a6b10-0000-7000-8000-000000000001',
  userId: '019a5f3c-0000-7000-8000-0000000000c1',
} as const;

/** Inès Robert (IR), admin of Atelier Nord who becomes its owner. */
const INES = {
  memberId: '019a6b10-0000-7000-8000-000000000002',
  userId: '019a5f3c-0000-7000-8000-0000000000c2',
} as const;

/** The transfer, its id. */
const TRANSFER: string = '019a6f60-4e5f-7a6b-8c7d-9e0f1a2b3c51';

/** When organization-service committed the transfer. */
const OCCURRED_AT: Date = new Date('2026-11-09T08:45:00Z');

/**
 * Builds the transfer of Atelier Nord from one membership to another.
 *
 * @param previousOwner - The membership that was the owner.
 * @param newOwner - The membership that becomes the owner.
 * @returns The transfer, each membership at version 3.
 */
function transfer(
  previousOwner: { readonly memberId: string; readonly userId: string },
  newOwner: { readonly memberId: string; readonly userId: string },
): ApplyOwnershipTransferInput {
  return {
    organizationId: ATELIER_NORD,
    transferId: TRANSFER,
    newOwner: { ...newOwner, membershipVersion: 3 },
    previousOwner: { ...previousOwner, membershipVersion: 3 },
    occurredAt: OCCURRED_AT,
  };
}

/** What the use case did, in order, with the role changes it gave the copy. */
interface Traced {
  // #region Properties
  /** The steps, in order: `begin`, the port calls, then `commit` or `rollback`. */
  readonly steps: string[];

  /** The changes the copy received, in order. */
  readonly changes: ApplyMemberEventInput[];

  /** The use case under test. */
  readonly useCase: ApplyOwnershipTransfer;
  // #endregion
}

/**
 * Wires the use case on a unit of work, a copy and a queue that write to one list of steps.
 *
 * @param failingMemberId - A membership whose change the copy refuses, if any.
 * @returns The steps, the changes and the use case.
 */
function traced(failingMemberId?: string, deleted = false): Traced {
  const steps: string[] = [];
  const changes: ApplyMemberEventInput[] = [];
  const store: MemberEventStore = {
    cleanUps: {
      enqueue: (): Promise<boolean> => {
        steps.push('enqueue');
        return Promise.resolve(true);
      },
      enqueueOwnerHandover: (trigger: OwnerHandoverTrigger): Promise<void> => {
        steps.push(
          trigger.kind === 'transfer'
            ? `ownerHandover:transfer:${trigger.transferId}`
            : `ownerHandover:${trigger.kind}`,
        );
        return Promise.resolve();
      },
    },
  };
  const unitOfWork: MemberEventUnitOfWork = {
    run: async <TResult>(work: (scope: MemberEventStore) => Promise<TResult>): Promise<TResult> => {
      steps.push('begin');
      try {
        const result: TResult = await work(store);
        steps.push('commit');
        return result;
      } catch (error: unknown) {
        steps.push('rollback');
        throw error;
      }
    },
  };
  const memberships: MembershipCopy = {
    apply: (change: ApplyMemberEventInput): Promise<void> => {
      steps.push(`apply:${change.memberId}:${change.role}`);
      if (change.memberId === failingMemberId) {
        return Promise.reject(new Error('The membership names another account.'));
      }
      changes.push(change);
      return Promise.resolve();
    },
  };
  const organizations: DeletedOrganizations = {
    isDeleted: (): Promise<boolean> => Promise.resolve(deleted),
  };
  return {
    steps,
    changes,
    useCase: new ApplyOwnershipTransfer(unitOfWork, memberships, organizations),
  };
}

describe('ApplyOwnershipTransfer: a transfer of an organization deleted for good is dropped', () => {
  it('changes no membership and enqueues no handover', async () => {
    const { steps, changes, useCase } = traced(undefined, true);

    await useCase.execute(transfer(CAMILLE, INES));

    expect(changes).toEqual([]);
    expect(steps).toEqual(['begin', 'commit']);
  });
});

describe('ApplyOwnershipTransfer: both role changes in one transaction', () => {
  it('applies each membership as a role change of its membership version: owner for the new owner, admin for the previous one', async () => {
    const { changes, useCase } = traced();

    await useCase.execute(transfer(CAMILLE, INES));

    expect(changes).toEqual([
      {
        kind: 'role-changed',
        memberId: CAMILLE.memberId,
        organizationId: ATELIER_NORD,
        userId: CAMILLE.userId,
        role: 'admin',
        version: 3,
        occurredAt: OCCURRED_AT,
      },
      {
        kind: 'role-changed',
        memberId: INES.memberId,
        organizationId: ATELIER_NORD,
        userId: INES.userId,
        role: 'owner',
        version: 3,
        occurredAt: OCCURRED_AT,
      },
    ]);
  });

  it('applies both changes, then enqueues the owner handover of the transfer, inside one unit of work and touching no space', async () => {
    const { steps, useCase } = traced();

    await useCase.execute(transfer(CAMILLE, INES));

    expect(steps).toEqual([
      'begin',
      `apply:${CAMILLE.memberId}:admin`,
      `apply:${INES.memberId}:owner`,
      `ownerHandover:transfer:${TRANSFER}`,
      'commit',
    ]);
  });

  it('applies the two memberships in the order of their ids whichever way the ownership moves', async () => {
    const { steps, useCase } = traced();

    await useCase.execute(transfer(INES, CAMILLE));

    expect(steps.filter((step: string): boolean => step.startsWith('apply:'))).toEqual([
      `apply:${CAMILLE.memberId}:owner`,
      `apply:${INES.memberId}:admin`,
    ]);
  });

  it('rolls the whole unit back when the copy refuses the second change, so neither stays', async () => {
    const { steps, useCase } = traced(INES.memberId);

    await expect(useCase.execute(transfer(CAMILLE, INES))).rejects.toThrow(
      'The membership names another account.',
    );

    expect(steps).toEqual([
      'begin',
      `apply:${CAMILLE.memberId}:admin`,
      `apply:${INES.memberId}:owner`,
      'rollback',
    ]);
  });

  it('enqueues no clean-up job: a transfer removes nobody', async () => {
    const { steps, useCase } = traced();

    await useCase.execute(transfer(CAMILLE, INES));

    expect(steps.some((step: string): boolean => step.startsWith('enqueue'))).toBe(false);
  });
});
