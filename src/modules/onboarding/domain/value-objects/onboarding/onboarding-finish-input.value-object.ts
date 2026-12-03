import type { OnboardingColor } from './onboarding-color.value-object.js';
import type { OnboardingPresetKey } from './onboarding-preset-key.value-object.js';

/** The name, explicit prefix, preset and content language used to provision the first space. */
export interface OnboardingFinishInput {
  // #region Properties
  /** Display name passed to the ordinary space creation command. */
  readonly name: string;

  /** Explicit prefix reserved by the ordinary space creation command. */
  readonly prefix: string;

  /** Preset whose lists and examples will be created. */
  readonly preset: OnboardingPresetKey;

  /** Space color, with the finish command defaulting to violet. */
  readonly color?: OnboardingColor;

  /** BCP 47 tag of the language of the created lists and example tasks, English without it. */
  readonly language?: string;
  // #endregion
}
