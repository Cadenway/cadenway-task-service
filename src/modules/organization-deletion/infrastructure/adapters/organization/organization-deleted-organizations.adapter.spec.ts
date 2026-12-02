import type { InternalTokenSigner } from '@cadenway/nest-common';
import { describe, expect, it, vi } from 'vitest';

import { OrganizationDeletedOrganizations } from './organization-deleted-organizations.adapter.js';

const origin = 'http://organization-service:3011';

function fixture(response: Response) {
  const sign = vi.fn<InternalTokenSigner['sign']>().mockResolvedValue('signed-task-fixture');
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response);
  return {
    sign,
    fetcher,
    source: new OrganizationDeletedOrganizations({ origin, signer: { sign } }, fetcher),
  };
}

describe('OrganizationDeletedOrganizations', () => {
  it('signs the system actor without organization and maps a contracted page', async () => {
    const { source, sign, fetcher } = fixture(
      Response.json({
        items: [
          {
            organizationId: '019A5F40-2B6D-7E1A-8C3F-5D7E9A1B3C50',
            deletedAt: '2026-11-20T03:00:00Z',
            ownerUserId: '019a5f3c-a1b2-7c3d-8e4f-5a6b7c8d9e32',
            organization: { name: 'Studio Pivot' },
          },
        ],
        nextCursor: 'next-page',
      }),
    );

    await expect(source.page('this-page')).resolves.toEqual({
      items: [
        {
          organizationId: '019a5f40-2b6d-7e1a-8c3f-5d7e9a1b3c50',
          deletedAt: new Date('2026-11-20T03:00:00Z'),
        },
      ],
      nextCursor: 'next-page',
    });
    expect(sign).toHaveBeenCalledWith('organization-service', {
      organizationId: null,
      actor: { type: 'system', id: 'task-service' },
      scopes: [],
    });
    const url = fetcher.mock.calls[0]?.[0];
    expect(url instanceof URL ? url.href : url).toBe(
      `${origin}/internal/v1/deleted-organizations?limit=100&cursor=this-page`,
    );
  });

  it('fails without echoing an unexpected answer', async () => {
    const { source } = fixture(
      new Response('{"secret":"x"}', {
        status: 403,
        headers: { 'content-type': 'application/problem+json' },
      }),
    );

    await expect(source.page(null)).rejects.toThrow(
      'The deleted organizations export is unavailable.',
    );
  });

  it('refuses a page outside the contract', async () => {
    const { source } = fixture(Response.json({ items: [{ organizationId: 'x' }] }));

    await expect(source.page(null)).rejects.toThrow('unavailable');
  });

  it('is not configured without origin and key', async () => {
    const source = new OrganizationDeletedOrganizations(null, vi.fn<typeof fetch>());

    expect(source.isConfigured()).toBe(false);
    await expect(source.page(null)).rejects.toThrow('not configured');
  });
});
