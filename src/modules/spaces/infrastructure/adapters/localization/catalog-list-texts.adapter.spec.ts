import { describe, expect, it } from 'vitest';

import { FRENCH_CATALOG } from '../../../../../infrastructure/localization/french-catalog.js';
import { CatalogListTexts } from './catalog-list-texts.adapter.js';

describe('CatalogListTexts', () => {
  const texts = new CatalogListTexts();

  it.each([undefined, 'en', 'de', 'fra'])(
    'names the first list and copy in English for %s',
    (tag) => {
      expect(texts.firstListName(tag)).toBe('First list');
      expect(texts.copySuffix(tag)).toBe(' (copy)');
    },
  );

  it.each(['fr', 'fr-FR', 'FR-ca'])(
    'reads the French names of the service catalog for %s',
    (tag) => {
      expect(texts.firstListName(tag)).toBe(FRENCH_CATALOG.firstListName);
      expect(texts.copySuffix(tag)).toBe(FRENCH_CATALOG.copySuffix);
    },
  );
});
