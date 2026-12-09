import { describe, expect, it } from 'vitest';

import { FRENCH_CATALOG } from '../../../../../infrastructure/localization/french-catalog.js';
import { CatalogSavedViewTexts } from './catalog-saved-view-texts.adapter.js';

describe('CatalogSavedViewTexts', () => {
  const texts = new CatalogSavedViewTexts();

  it.each([undefined, 'en', 'de'])('suffixes a copy in English for %s', (tag) => {
    expect(texts.copySuffix(tag)).toBe(' (copy)');
  });

  it.each(['fr', 'FR-ca'])('reads the French suffix of the service catalog for %s', (tag) => {
    expect(texts.copySuffix(tag)).toBe(FRENCH_CATALOG.copySuffix);
  });
});
