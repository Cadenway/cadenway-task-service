import { describe, expect, it } from 'vitest';

import { onboardingLanguageOf } from './onboarding-language.policy.js';

describe('onboardingLanguageOf', () => {
  it.each(['fr', 'FR', 'fr-FR', 'FR-ca', 'fr-x-private'])('reads %s as French', (tag) => {
    expect(onboardingLanguageOf(tag)).toBe('fr');
  });

  it.each(['en', 'en-GB', 'de', 'fra', 'frr', 'fr_FR', '', 'french'])(
    'reads %s as English',
    (tag) => {
      expect(onboardingLanguageOf(tag)).toBe('en');
    },
  );

  it('defaults to English without a tag', () => {
    expect(onboardingLanguageOf(undefined)).toBe('en');
  });
});
