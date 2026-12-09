/**
 * Reads the list names the service writes itself in the language of a request: English by
 * default, French for a `fr` or `fr-*` BCP 47 tag.
 */
export interface ListTexts {
  // #region Methods
  /** Name of the list created with a space ("First list"). */
  firstListName(languageTag: string | undefined): string;

  /** Suffix appended to the name of a duplicated list (" (copy)"). */
  copySuffix(languageTag: string | undefined): string;
  // #endregion
}
