import { FRENCH_CATALOG } from '../../../../../infrastructure/localization/french-catalog.js';
import type { OnboardingTexts } from '../../../application/ports/outbound/localization/onboarding/onboarding-texts.port.js';
import { englishPresetContent } from '../../../domain/policies/onboarding/onboarding-preset.policy.js';
import type { OnboardingLanguage } from '../../../domain/value-objects/onboarding/onboarding-language.value-object.js';
import type { OnboardingPresetContent } from '../../../domain/value-objects/onboarding/onboarding-preset-content.value-object.js';
import type { OnboardingPresetKey } from '../../../domain/value-objects/onboarding/onboarding-preset-key.value-object.js';

/** Serves the English preset text of the domain and the French one of the service catalog. */
export class CatalogOnboardingTexts implements OnboardingTexts {
  // #region Methods
  /** Returns the preset content in `language`. */
  public presetContent(
    key: OnboardingPresetKey,
    language: OnboardingLanguage,
  ): OnboardingPresetContent {
    return language === 'fr' ? FRENCH_CATALOG.onboardingPresets[key] : englishPresetContent(key);
  }
  // #endregion
}
