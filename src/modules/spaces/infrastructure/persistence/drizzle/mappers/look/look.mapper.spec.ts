import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { LOOK_ICONS } from '../../../../../domain/value-objects/look/look-icon.value-object.js';
import { toSpace, toSpaceStatuses } from '../space/space.mapper.js';
import type { SpaceRow } from '../space/space.mapper.js';
import { spaces } from '../../schemas/space/space.schema.js';
import { storedLookIcon, toLookColor, toLookIcon } from './look.mapper.js';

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

describe('storedLookIcon: an update keeps the key of a later release unless the icon changes', () => {
  /** Renders the assignment the update of a space sends. */
  function rendered(icon: string | null): { readonly sql: string; readonly params: unknown[] } {
    return new PgDialect().sqlToQuery(storedLookIcon(spaces.icon, toLookIcon(icon)));
  }

  it('keeps the stored key while the snapshot has no icon and the stored key is outside the set', () => {
    const { sql: text, params } = rendered(null);

    expect(text).toMatch(
      /^case when \$1::text is null and "spaces"\."icon" is not null and "spaces"\."icon" not in \(\$2, /u,
    );
    expect(text).toMatch(/then "spaces"\."icon" else \$\d+::text end$/u);
    expect(params.slice(1, 1 + LOOK_ICONS.length)).toEqual([...LOOK_ICONS]);
    expect(params[0]).toBeNull();
  });

  it('writes an icon of the set whatever is stored', () => {
    const { params } = rendered('buildings');

    expect(params[0]).toBe('buildings');
    expect(params.at(-1)).toBe('buildings');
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
