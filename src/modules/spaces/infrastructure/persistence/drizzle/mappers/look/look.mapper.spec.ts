import { describe, expect, it } from 'vitest';

import { LOOK_ICONS } from '../../../../../domain/value-objects/look/look-icon.value-object.js';
import { toSpace, toSpaceStatuses } from '../space/space.mapper.js';
import type { SpaceRow } from '../space/space.mapper.js';
import { toLookColor, toLookIcon } from './look.mapper.js';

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

describe('toLookIcon: a stored icon is read, whatever release wrote it', () => {
  it('keeps every icon of the set and the absence of an icon', () => {
    for (const icon of LOOK_ICONS) {
      expect(toLookIcon(icon)).toBe(icon);
    }
    expect(toLookIcon(null)).toBeNull();
  });

  it('reads a key this release does not know as the default appearance instead of failing', () => {
    expect(toLookIcon('sailboat')).toBeNull();
  });

  it('still refuses a color outside the palette', () => {
    expect(() => toLookColor('chartreuse')).toThrow('outside the palette');
  });
});

describe('toSpace: a row written by a later release stays readable', () => {
  it('restores a space whose icon is an unknown key with no icon', () => {
    expect(toSpace(spaceRow('sailboat')).snapshot.icon).toBeNull();
  });

  it('restores a space whose icon is a known key unchanged', () => {
    expect(toSpace(spaceRow('buildings')).snapshot.icon).toBe('buildings');
  });
});
