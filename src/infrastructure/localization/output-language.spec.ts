import { describe, expect, it } from 'vitest';

import { selectsFrench } from './output-language.js';

describe('selectsFrench', () => {
  it.each(['fr', 'FR', 'fr-FR', 'FR-ca', 'fr-x-private'])('selects French for %s', (tag) => {
    expect(selectsFrench(tag)).toBe(true);
  });

  it.each([undefined, '', 'en', 'en-GB', 'fra', 'fr_FR', 'frx', 'de-fr'])(
    'keeps English for %s',
    (tag) => {
      expect(selectsFrench(tag)).toBe(false);
    },
  );
});
