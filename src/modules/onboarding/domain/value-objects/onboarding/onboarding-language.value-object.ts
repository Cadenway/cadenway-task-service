/**
 * Language of the content a preset creates: `fr` when the `language` tag of `OnboardingFinish`
 * is French, `en` otherwise or without a tag (`finishOnboardingInternal` in
 * `openapi/internal/task-service.yaml`).
 */
export type OnboardingLanguage = 'en' | 'fr';
