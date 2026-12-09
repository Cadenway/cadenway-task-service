import { FRENCH_CATALOG } from '../../../../../infrastructure/localization/french-catalog.js';
import { selectsFrench } from '../../../../../infrastructure/localization/output-language.js';
import type { SavedViewTexts } from '../../../application/ports/outbound/localization/view/saved-view-texts.port.js';
import { SAVED_VIEW_COPY_SUFFIX } from '../../../domain/aggregates/view/saved-view.entity.js';

/** Serves the English copy suffix of the domain and the French one of the service catalog. */
export class CatalogSavedViewTexts implements SavedViewTexts {
  // #region Methods
  /** " (copy)", or its French translation for a French tag. */
  public copySuffix(languageTag: string | undefined): string {
    return selectsFrench(languageTag) ? FRENCH_CATALOG.copySuffix : SAVED_VIEW_COPY_SUFFIX;
  }
  // #endregion
}
