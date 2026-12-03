import type { OnboardingFinishInput } from './onboarding-finish-input.value-object.js';

/** The normalized finish command, with its color default applied, that the wizard state records. */
export type OnboardingFinishPlan = Required<Omit<OnboardingFinishInput, 'language'>>;
