import type {
  OrganizationDeletedV1,
  OrganizationDeletionScheduledV1,
} from '@cadenway/contracts/events/organization-service';
import type { EventConsumers, EventContext } from '@cadenway/nest-messaging';
import { describe, expect, it, vi } from 'vitest';

import { OrganizationDeletionEventsHandler } from './organization-deletion-events.handler.js';

const redelivery = { delaysMs: [1_000], maxDeliveries: 2 };

function setup(enabled: boolean) {
  const subscribe = vi.fn<EventConsumers['subscribe']>().mockResolvedValue(undefined);
  const execute = vi.fn().mockResolvedValue({ outcome: 'applied', erasureEnqueued: false });
  const handler = new OrganizationDeletionEventsHandler(
    { subscribe },
    { execute },
    redelivery,
    enabled,
  );
  return { subscribe, execute, handler };
}

describe('OrganizationDeletionEventsHandler', () => {
  it('subscribes nothing while the deletion is not enabled', async () => {
    const { subscribe, handler } = setup(false);

    await handler.onApplicationBootstrap();

    expect(subscribe).not.toHaveBeenCalled();
  });

  it('binds the three durable consumers the NATS grants name, with the redelivery schedule', async () => {
    const { subscribe, handler } = setup(true);

    await handler.onApplicationBootstrap();

    expect(subscribe.mock.calls.map(([options]) => [options.handler, options.event])).toEqual([
      ['organization-deletion-scheduled', 'organization.deletion-scheduled.v1'],
      ['organization-deletion-cancelled', 'organization.deletion-cancelled.v1'],
      ['organization-deleted', 'organization.deleted.v1'],
    ]);
    for (const [options] of subscribe.mock.calls) expect(options.redelivery).toBe(redelivery);
  });

  it('applies a final deletion with its lower-cased organization, sequence and time', async () => {
    const { subscribe, execute, handler } = setup(true);
    await handler.onApplicationBootstrap();
    const deleted = subscribe.mock.calls[2]?.[0] as unknown as
      | { handle: (payload: OrganizationDeletedV1, context: EventContext) => Promise<void> }
      | undefined;
    const context = { signal: new AbortController().signal } as EventContext;

    await deleted?.handle(
      {
        id: '019a7a10-2b3c-7d4e-8f5a-6b7c8d9e0f23',
        occurredAt: '2027-01-01T10:00:00Z',
        organizationId: '019A5F3C-8D2E-7C4A-9B1F-3E5D7A9C1B2F',
        actor: { type: 'system', id: 'organization-service' },
        version: 7,
        deletionId: '019a7a10-2b3c-7d4e-8f5a-6b7c8d9e0f11',
        deletionSequence: 3,
        ownerUserId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30',
        organization: { name: 'Atelier Nord' },
      },
      context,
    );

    expect(execute).toHaveBeenCalledExactlyOnceWith({
      kind: 'deleted',
      organizationId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f',
      deletionSequence: 3,
      occurredAt: new Date('2027-01-01T10:00:00Z'),
      deleteAt: null,
    });
  });

  it('applies a scheduling with its deleteAt, kept with the stop of the intake', async () => {
    const { subscribe, execute, handler } = setup(true);
    await handler.onApplicationBootstrap();
    const scheduled = subscribe.mock.calls[0]?.[0] as unknown as
      | {
          handle: (
            payload: OrganizationDeletionScheduledV1,
            context: EventContext,
          ) => Promise<void>;
        }
      | undefined;
    const context = { signal: new AbortController().signal } as EventContext;

    await scheduled?.handle(
      {
        id: '019a7a10-2b3c-7d4e-8f5a-6b7c8d9e0f21',
        occurredAt: '2027-01-01T10:00:00Z',
        organizationId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f',
        actor: { type: 'user', id: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30' },
        version: 5,
        deletionId: '019a7a10-2b3c-7d4e-8f5a-6b7c8d9e0f11',
        deletionSequence: 1,
        deleteAt: '2027-01-31T10:00:00Z',
        organization: { name: 'Atelier Nord' },
      },
      context,
    );

    expect(execute).toHaveBeenCalledExactlyOnceWith({
      kind: 'scheduled',
      organizationId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f',
      deletionSequence: 1,
      occurredAt: new Date('2027-01-01T10:00:00Z'),
      deleteAt: new Date('2027-01-31T10:00:00Z'),
    });
  });
});
