import { FRENCH_CATALOG } from '../../../../../infrastructure/localization/french-catalog.js';
import { selectsFrench } from '../../../../../infrastructure/localization/output-language.js';
import type { ListTexts } from '../../../application/ports/outbound/localization/list/list-texts.port.js';
import {
  FIRST_LIST_NAME,
  LIST_COPY_SUFFIX,
} from '../../../domain/policies/list/list-name.policy.js';

/** Serves the English list names of the domain and the French ones of the service catalog. */
export class CatalogListTexts implements ListTexts {
  // #region Methods
  /** "First list", or its French translation for a French tag. */
  public firstListName(languageTag: string | undefined): string {
    return selectsFrench(languageTag) ? FRENCH_CATALOG.firstListName : FIRST_LIST_NAME;
  }

  /** " (copy)", or its French translation for a French tag. */
  public copySuffix(languageTag: string | undefined): string {
    return selectsFrench(languageTag) ? FRENCH_CATALOG.copySuffix : LIST_COPY_SUFFIX;
  }
  // #endregion
}
