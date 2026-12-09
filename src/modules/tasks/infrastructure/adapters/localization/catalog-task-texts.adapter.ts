import { FRENCH_CATALOG } from '../../../../../infrastructure/localization/french-catalog.js';
import { selectsFrench } from '../../../../../infrastructure/localization/output-language.js';
import type { TaskTexts } from '../../../application/ports/outbound/localization/task/task-texts.port.js';
import { ENGLISH_LIST_EXPORT_LABELS } from '../../../domain/policies/reporting/list-export-labels.policy.js';
import { TASK_COPY_SUFFIX } from '../../../domain/policies/task/task-copy-name.policy.js';
import type { ListExportLabels } from '../../../domain/value-objects/reporting/list-export-labels.value-object.js';

/** Serves the English texts of the domain and the French ones of the service catalog. */
export class CatalogTaskTexts implements TaskTexts {
  // #region Methods
  /** " (copy)", or its French translation for a French tag. */
  public copySuffix(languageTag: string | undefined): string {
    return selectsFrench(languageTag) ? FRENCH_CATALOG.copySuffix : TASK_COPY_SUFFIX;
  }

  /** The English export texts, or the French ones for a French tag. */
  public listExportLabels(languageTag: string | undefined): ListExportLabels {
    return selectsFrench(languageTag) ? FRENCH_CATALOG.listExport : ENGLISH_LIST_EXPORT_LABELS;
  }
  // #endregion
}
