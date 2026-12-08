import { describe, expect, it } from 'vitest';

import { LOOK_ICONS } from '../../value-objects/look/look-icon.value-object.js';
import { isLookIcon } from './look-icon.policy.js';

describe('isLookIcon: a stored icon is known when it is one of LOOK_ICONS', () => {
  it('knows every icon of the set', () => {
    for (const icon of LOOK_ICONS) {
      expect(isLookIcon(icon)).toBe(true);
    }
  });

  it('does not know none or a key of a later release', () => {
    expect(isLookIcon(null)).toBe(false);
    expect(isLookIcon('sailboat')).toBe(false);
  });
});
