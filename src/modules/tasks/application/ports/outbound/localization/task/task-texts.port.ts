import type { ListExportLabels } from '../../../../../domain/value-objects/reporting/list-export-labels.value-object.js';

/**
 * Reads the texts the tasks module writes itself in the language of a request: English by
 * default, French for a `fr` or `fr-*` BCP 47 tag.
 */
export interface TaskTexts {
  // #region Methods
  /** Suffix appended to the name of a duplicated task (" (copy)"). */
  copySuffix(languageTag: string | undefined): string;

  /** Header cells and default status and priority labels of the list CSV export. */
  listExportLabels(languageTag: string | undefined): ListExportLabels;
  // #endregion
}
