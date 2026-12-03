import type { OnboardingLanguage } from './onboarding-language.value-object.js';

/** Ordered space content provisioned with the normal space, list and task creation policies. */
export interface OnboardingPreset {
  // #region Properties
  /** Language of the names and descriptions below, and of the ordinary first list of `blank`. */
  readonly language: OnboardingLanguage;

  /** Description of the space created from the preset. */
  readonly spaceDescription: string;

  /**
   * Complete list set in creation order, the first one created with the space. Empty for `blank`,
   * which reuses the ordinary first list of a new space in `language`.
   */
  readonly listNames: readonly string[];

  /** Sample tasks in creation order, all assigned to the member who finishes the wizard. */
  readonly examples: readonly {
    readonly name: string;
    readonly listIndex: number;
    readonly status: 'progress' | 'todo';
    readonly priority: 'moyenne';
    readonly description: string;
  }[];
  // #endregion
}
