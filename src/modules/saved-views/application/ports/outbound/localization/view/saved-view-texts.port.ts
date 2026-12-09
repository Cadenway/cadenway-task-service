/**
 * Reads the texts the saved-views module writes itself in the language of a request: English by
 * default, French for a `fr` or `fr-*` BCP 47 tag.
 */
export interface SavedViewTexts {
  // #region Methods
  /** Suffix appended to the name of a duplicated view (" (copy)"). */
  copySuffix(languageTag: string | undefined): string;
  // #endregion
}
