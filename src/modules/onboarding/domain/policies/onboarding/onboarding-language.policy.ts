import type { OnboardingLanguage } from '../../value-objects/onboarding/onboarding-language.value-object.js';

/**
 * Resolves the language of the preset content from the BCP 47 tag of `OnboardingFinish`: French
 * when the tag, compared without regard to case, is `fr` or starts with `fr-` (`fr-FR`, `FR-ca`),
 * English otherwise and without a tag (`OnboardingFinish.language` in
 * `openapi/internal/task-service.yaml`).
 */
export function onboardingLanguageOf(tag: string | undefined): OnboardingLanguage {
  const normalized = tag?.toLowerCase();
  return normalized === 'fr' || normalized?.startsWith('fr-') === true ? 'fr' : 'en';
}
