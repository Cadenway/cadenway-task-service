import type { InternalTokenSigner } from '@cadenway/nest-common';
import { describe, expect, it, vi } from 'vitest';

import { OrganizationDeletionStatesAdapter } from './organization-deletion-states.adapter.js';

const id = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';
const second = '019a5f40-2b6d-7e1a-8c3f-5d7e9a1b3c50';
const third = '019a5f41-3c7e-7f2b-9d4a-6e8f0a2b4c61';
const fourth = '019a5f42-4d8f-7a3c-8e5b-7f9a1b3c5d72';
const origin = 'http://organization-service:3011';

function fixture(response: Response) {
  const sign = vi.fn<InternalTokenSigner['sign']>().mockResolvedValue('signed-task-fixture');
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response);
  return {
    sign,
    fetcher,
    source: new OrganizationDeletionStatesAdapter({ origin, signer: { sign } }, fetcher),
  };
}

describe('OrganizationDeletionStatesAdapter', () => {
  it('reads a validated pending page as the system actor and maps it', async () => {
    const page = {
      items: [
        {
          organizationId: id,
          deletionSequence: 1,
          deletionId: id,
          deleteAt: '2027-01-01T10:00:00Z',
        },
      ],
      nextCursor: null,
    };
    const { source, sign, fetcher } = fixture(Response.json(page));
    await expect(source.pendingPage('cursor')).resolves.toEqual({
      items: [
        { organizationId: id, deletionSequence: 1, deleteAt: new Date('2027-01-01T10:00:00Z') },
      ],
      nextCursor: null,
    });
    expect(sign).toHaveBeenCalledWith('organization-service', {
      organizationId: null,
      actor: { type: 'system', id: 'task-service' },
      scopes: [],
    });
    const url = fetcher.mock.calls[0]?.[0];
    expect(url instanceof URL ? url.href : url).toBe(
      `${origin}/internal/v1/pending-organization-deletions?limit=100&cursor=cursor`,
    );
  });

  it('posts the requested IDs and validates the lookup response', async () => {
    const states = {
      items: [
        {
          organizationId: id.toUpperCase(),
          status: 'deleted',
          deletionSequence: null,
          pendingDeletion: null,
        },
        { organizationId: second, status: 'active', deletionSequence: 4, pendingDeletion: null },
        {
          organizationId: third,
          status: 'pending-deletion',
          deletionSequence: 5,
          pendingDeletion: { deletionId: id, deleteAt: '2027-01-01T10:00:00Z' },
        },
      ],
      unknown: [fourth.toUpperCase()],
    };
    const { source, fetcher } = fixture(Response.json(states));
    await expect(source.lookup([id])).resolves.toEqual({
      items: [
        { organizationId: id, status: 'deleted', deletionSequence: null },
        { organizationId: second, status: 'active', deletionSequence: 4 },
        {
          organizationId: third,
          status: 'pending-deletion',
          deletionSequence: 5,
          deleteAt: new Date('2027-01-01T10:00:00Z'),
        },
      ],
      unknown: [fourth],
    });
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify({ organizationIds: [id] }),
    });
  });

  it('rejects invalid responses and unavailable endpoints without upstream details', async () => {
    const invalid = fixture(Response.json({ items: ['private'] }));
    await expect(invalid.source.pendingPage(null)).rejects.toThrow(
      'The organization deletion states source is unavailable.',
    );
    for (const status of [404, 503]) {
      const unavailable = fixture(new Response('private', { status }));
      await expect(unavailable.source.lookup([id])).rejects.toThrow(
        'The organization deletion states source is unavailable.',
      );
    }
  });

  it('refuses to read without a configured connection', async () => {
    const source = new OrganizationDeletionStatesAdapter(null, vi.fn<typeof fetch>());
    await expect(source.pendingPage(null)).rejects.toThrow('not configured');
  });
});
