import { eventSchemas } from '@cadenway/contracts/events/organization-service';
import type { OrganizationOwnershipTransferredV1 } from '@cadenway/contracts/events/organization-service';
import type { EventConsumers, EventRedelivery } from '@cadenway/nest-messaging';
import { describe, expect, it, vi } from 'vitest';

import type { ApplyOwnershipTransferInput } from '../../../../application/use-cases/commands/membership/apply-ownership-transfer/apply-ownership-transfer.input.js';
import type { ApplyOwnershipTransfer } from '../../../../application/use-cases/commands/membership/apply-ownership-transfer/apply-ownership-transfer.use-case.js';
import { OwnershipTransferredHandler } from './ownership-transferred.handler.js';

const redelivery: EventRedelivery = { delaysMs: [1_000], maxDeliveries: 3 };

/** The example of the contract: Inès Robert becomes owner of Atelier Nord, ids in upper case. */
const transferred: OrganizationOwnershipTransferredV1 = {
  id: '019a6f60-4e5f-7a6b-8c7d-9e0f1a2b3c62',
  occurredAt: '2026-11-09T08:45:00Z',
  organizationId: '019A5F3C-8D2E-7C4A-9B1F-3E5D7A9C1B2F',
  actor: { type: 'user', id: '019a5f3c-9e1f-7b2a-8c3d-4e5f6a7b8c31' },
  version: 4,
  transferId: '019a6f60-4e5f-7a6b-8c7d-9e0f1a2b3c51',
  newOwner: {
    memberId: '019A5F3D-1A2B-7C3D-8E4F-5A6B7C8D9E41',
    userId: '019A5F3C-9E1F-7B2A-8C3D-4E5F6A7B8C31',
    role: 'owner',
    previousRole: 'admin',
    membershipVersion: 3,
  },
  previousOwner: {
    memberId: '019A5F3D-1A2B-7C3D-8E4F-5A6B7C8D9E40',
    userId: '019A5F3C-8D2E-7C4A-9B1F-3E5D7A9C1B30',
    role: 'admin',
    previousRole: 'owner',
    membershipVersion: 5,
  },
};

/** A registration of the kit, as the handler gives it. */
interface Registration {
  // #region Properties
  /** The handler name, after `task-service__`. */
  readonly handler: string;

  /** The event the consumer filters. */
  readonly event: string;

  /** The validators of the events. */
  readonly schemas: unknown;

  /** The redelivery schedule. */
  readonly redelivery: EventRedelivery;

  /** What the kit calls for each delivery. */
  readonly handle: (payload: OrganizationOwnershipTransferredV1) => Promise<void>;
  // #endregion
}

/**
 * Starts the handler over a use case and returns what it registered.
 *
 * @param execute - The use case.
 * @returns The registrations, in order.
 */
async function registrationsOver(
  execute: (input: ApplyOwnershipTransferInput) => Promise<void>,
): Promise<readonly Registration[]> {
  const registrations: Registration[] = [];
  const consumers = {
    subscribe: (registration: Registration): Promise<void> => {
      registrations.push(registration);
      return Promise.resolve();
    },
  } as unknown as EventConsumers;
  const useCase = { execute } as unknown as ApplyOwnershipTransfer;
  await new OwnershipTransferredHandler(consumers, useCase, redelivery).onApplicationBootstrap();
  return registrations;
}

describe('OwnershipTransferredHandler', () => {
  it('registers one durable consumer under its granted name, on the event, with the schedule and the whole history', async () => {
    const registrations = await registrationsOver(() => Promise.resolve());

    expect(registrations).toHaveLength(1);
    expect(registrations[0]).toMatchObject({
      handler: 'project-ownership-transferred',
      event: 'organization.ownership-transferred.v1',
      schemas: eventSchemas,
      redelivery,
    });
    expect(registrations[0]).not.toHaveProperty('deliverPolicy');
  });

  it('passes both memberships with their versions and lower-cased ids to the use case', async () => {
    const execute = vi.fn<(input: ApplyOwnershipTransferInput) => Promise<void>>(() =>
      Promise.resolve(),
    );
    const [registration] = await registrationsOver(execute);

    await registration?.handle(transferred);

    expect(execute).toHaveBeenCalledExactlyOnceWith({
      organizationId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f',
      transferId: '019a6f60-4e5f-7a6b-8c7d-9e0f1a2b3c51',
      newOwner: {
        memberId: '019a5f3d-1a2b-7c3d-8e4f-5a6b7c8d9e41',
        userId: '019a5f3c-9e1f-7b2a-8c3d-4e5f6a7b8c31',
        membershipVersion: 3,
      },
      previousOwner: {
        memberId: '019a5f3d-1a2b-7c3d-8e4f-5a6b7c8d9e40',
        userId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30',
        membershipVersion: 5,
      },
      occurredAt: new Date('2026-11-09T08:45:00Z'),
    });
  });

  it('rethrows the error of the use case so the kit redelivers the event', async () => {
    const failure = new Error('canceling statement due to lock timeout');
    const [registration] = await registrationsOver(() => Promise.reject(failure));

    await expect(registration?.handle(transferred)).rejects.toBe(failure);
  });
});
