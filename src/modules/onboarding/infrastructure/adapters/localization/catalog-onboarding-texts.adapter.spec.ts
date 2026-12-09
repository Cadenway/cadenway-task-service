import { describe, expect, it } from 'vitest';

import { FRENCH_CATALOG } from '../../../../../infrastructure/localization/french-catalog.js';
import { englishPresetContent } from '../../../domain/policies/onboarding/onboarding-preset.policy.js';
import type { OnboardingPresetKey } from '../../../domain/value-objects/onboarding/onboarding-preset-key.value-object.js';
import { CatalogOnboardingTexts } from './catalog-onboarding-texts.adapter.js';

const presets: readonly OnboardingPresetKey[] = ['dev', 'mkt', 'agency', 'blank'];

describe('CatalogOnboardingTexts', () => {
  const texts = new CatalogOnboardingTexts();

  it.each(presets)('serves the English %s content of the domain in English', (key) => {
    expect(texts.presetContent(key, 'en')).toEqual(englishPresetContent(key));
  });

  it.each(presets)('serves the French %s content of the service catalog in French', (key) => {
    expect(texts.presetContent(key, 'fr')).toEqual(FRENCH_CATALOG.onboardingPresets[key]);
  });

  it.each(['dev', 'mkt', 'agency'] as const)(
    'translates every %s list and example task one for one',
    (key) => {
      const english = englishPresetContent(key);
      const french = texts.presetContent(key, 'fr');
      expect(french.listNames).toHaveLength(english.listNames.length);
      expect(french.examples?.names).toHaveLength(english.examples?.names.length ?? 0);
      expect(french.examples?.names).not.toEqual(english.examples?.names);
    },
  );
});
