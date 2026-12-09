/** Text a preset creates in one language (`POST /v1/me/onboarding/finish`). */
export interface OnboardingPresetContent {
  // #region Properties
  /** Description of the created space. */
  readonly spaceDescription: string;

  /** List names in creation order; none for `blank`. */
  readonly listNames: readonly string[];

  /** Example task names in creation order and the description they share; none for `blank`. */
  readonly examples?: { readonly description: string; readonly names: readonly string[] };
  // #endregion
}
