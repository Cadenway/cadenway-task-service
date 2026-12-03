import { describe, expect, it } from 'vitest';

import { firstListName } from './first-list-name.policy.js';

describe('firstListName', () => {
  it.each(['fr', 'FR', 'fr-FR', 'FR-ca'])('names the first list "Première liste" for %s', (tag) => {
    expect(firstListName(tag)).toBe('Première liste');
  });

  it.each(['en', 'en-US', 'de', 'fra', 'fr_FR', ''])(
    'names the first list "First list" for %s',
    (tag) => {
      expect(firstListName(tag)).toBe('First list');
    },
  );

  it('names the first list "First list" without a tag', () => {
    expect(firstListName(undefined)).toBe('First list');
  });
});
