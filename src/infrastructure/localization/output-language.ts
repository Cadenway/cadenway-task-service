/**
 * Tells whether a BCP 47 `language` tag of a request selects French for the text task-service
 * writes itself: `fr` or a tag starting with `fr-` (`fr-FR`, `FR-ca`), compared without regard
 * to case. Any other tag, and a missing one, selects English (`SpaceCreation`, `OnboardingFinish`,
 * `ListDuplicate`, `TaskDuplicate`, `SavedViewDuplicate`, `BulkTaskDuplicateAction` and the
 * `language` parameter of `exportListTasksInternal` in `openapi/internal/task-service.yaml`).
 */
export function selectsFrench(languageTag: string | undefined): boolean {
  const normalized = languageTag?.toLowerCase();
  return normalized === 'fr' || normalized?.startsWith('fr-') === true;
}
