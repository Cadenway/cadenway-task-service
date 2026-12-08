import { describe, expect, it } from 'vitest';

import { toSpace, toSpaceStatuses } from '../space/space.mapper.js';
import type { SpaceRow } from '../space/space.mapper.js';
import { toLookColor } from './look.mapper.js';

/** A stored space, with the icon under test. */
function spaceRow(icon: string | null): SpaceRow {
  return {
    organizationId: '0197a2c8-0000-7000-8000-000000000001',
    id: '0197a2c8-0000-7000-8000-000000000002',
    name: 'Atelier Nord',
    prefix: 'CAD',
    description: null,
    icon,
    color: 'gris',
    visibility: 'organization',
    ownerUserId: '0197a2c8-0000-7000-8000-000000000003',
    awaitingOwner: false,
    statuses: toSpaceStatuses({}),
    deletedAt: null,
    deletedByType: null,
    deletedById: null,
    restoredAt: null,
    createdAt: new Date('2026-12-01T09:00:00.000Z'),
    updatedAt: new Date('2026-12-01T09:00:00.000Z'),
    version: 1,
  };
}

describe('toLookColor: a stored color is checked against the palette', () => {
  it('refuses a color outside the palette', () => {
    expect(() => toLookColor('chartreuse')).toThrow('outside the palette');
  });
});

describe('toSpace: a row written by a later release stays readable', () => {
  it('restores a space whose icon is an unknown key with that key, without failing', () => {
    expect(toSpace(spaceRow('sailboat')).snapshot.icon).toBe('sailboat');
  });

  it('restores a space whose icon is a known key or none unchanged', () => {
    expect(toSpace(spaceRow('buildings')).snapshot.icon).toBe('buildings');
    expect(toSpace(spaceRow(null)).snapshot.icon).toBeNull();
  });
});
