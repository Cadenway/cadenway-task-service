import type { OnboardingLanguage } from '../../../../../domain/value-objects/onboarding/onboarding-language.value-object.js';
import type { OnboardingPresetContent } from '../../../../../domain/value-objects/onboarding/onboarding-preset-content.value-object.js';
import type { OnboardingPresetKey } from '../../../../../domain/value-objects/onboarding/onboarding-preset-key.value-object.js';

/** Reads the text of a preset in a language: English from the domain, French from the catalog. */
export interface OnboardingTexts {
  // #region Methods
  /** Returns the space description, list names and example tasks of `key` in `language`. */
  presetContent(key: OnboardingPresetKey, language: OnboardingLanguage): OnboardingPresetContent;
  // #endregion
}
