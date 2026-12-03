/** Name of the list created with every space, by content language. */
const firstListNames = {
  en: 'First list',
  fr: 'Première liste',
} as const satisfies Readonly<Record<'en' | 'fr', string>>;

/**
 * Names the list created with a space from the BCP 47 `language` tag of `SpaceCreation`: the
 * French name when the tag, compared without regard to case, is `fr` or starts with `fr-` (`fr-FR`,
 * `FR-ca`), the English name otherwise and without a tag (`createSpaceInternal` in
 * `openapi/internal/task-service.yaml`). The French name is the mockup's, from the toast
 * "Espace créé".
 */
export function firstListName(languageTag: string | undefined): string {
  const normalized = languageTag?.toLowerCase();
  const french = normalized === 'fr' || normalized?.startsWith('fr-') === true;
  return firstListNames[french ? 'fr' : 'en'];
}
