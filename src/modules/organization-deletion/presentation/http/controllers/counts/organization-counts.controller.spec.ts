import 'reflect-metadata';

import { runWithOrganizationContext } from '@cadenway/nest-common';
import { HEADERS_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { describe, expect, it, vi } from 'vitest';

import { OrganizationCountsRefusal } from '../../../../application/models/counts/organization-counts-refusal.model.js';
import type { GetOrganizationContentCounts } from '../../../../application/use-cases/queries/counts/get-organization-content-counts/get-organization-content-counts.use-case.js';
import { OrganizationCountsController } from './organization-counts.controller.js';

const organizationId = '019A5F3C-8D2E-7C4A-9B1F-3E5D7A9C1B2F';
const camille = '019A5F3C-8D2E-7C4A-9B1F-3E5D7A9C1B30';

function asCamille<T>(work: () => Promise<T>): Promise<T> {
  return runWithOrganizationContext(
    { organizationId, actor: { type: 'user', id: camille }, role: null, scopes: [] },
    work,
  );
}

function controller(execute: GetOrganizationContentCounts['execute']) {
  return new OrganizationCountsController({ execute } as GetOrganizationContentCounts);
}

describe('OrganizationCountsController', () => {
  it('serves the counts route to the API gateway, uncached', () => {
    const handler = Object.getOwnPropertyDescriptor(OrganizationCountsController.prototype, 'get')
      ?.value as object;
    expect(Reflect.getMetadata('cadenway:internal-access', OrganizationCountsController)).toEqual({
      issuers: ['api-gateway'],
      actors: ['user'],
      organization: 'required',
    });
    expect(Reflect.getMetadata(PATH_METADATA, OrganizationCountsController)).toBe(
      'internal/v1/organizations/current',
    );
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe('counts');
    expect(Reflect.getMetadata(HEADERS_METADATA, handler)).toEqual([
      { name: 'Cache-Control', value: 'private, no-store' },
    ]);
  });

  it('counts for the verified actor and organization in lower case, returning only the two numbers', async () => {
    const execute = vi
      .fn<GetOrganizationContentCounts['execute']>()
      .mockResolvedValue({ spaces: 6, tasks: 1284 });

    await expect(asCamille(() => controller(execute).get())).resolves.toEqual({
      spaces: 6,
      tasks: 1284,
    });
    expect(execute).toHaveBeenCalledWith({
      organizationId: organizationId.toLowerCase(),
      actorUserId: camille.toLowerCase(),
    });
  });

  it.each([
    ['role-forbidden', 403, 'organization.role-forbidden'],
    ['organization-not-found', 404, 'organization.not-found'],
  ] as const)('answers the refusal %s as %i %s', async (reason, status, code) => {
    const execute = vi
      .fn<GetOrganizationContentCounts['execute']>()
      .mockRejectedValue(new OrganizationCountsRefusal(reason));

    await expect(asCamille(() => controller(execute).get())).rejects.toMatchObject({
      problem: { status, code },
    });
  });
});
