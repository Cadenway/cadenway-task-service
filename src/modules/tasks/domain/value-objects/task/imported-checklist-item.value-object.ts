/**
 * A checked item of the initial checklist of an imported task: unlike a new item, it keeps the
 * tick of its source ("Checklists ... ticked when complete", "Trello" of
 * `openapi/public/imports.yaml`).
 */
export interface ImportedChecklistItem {
  // #region Properties
  /** "Élément de checklist", trimmed, 1 to 300 characters. */
  readonly text: string;

  /** Whether the source marks it complete. */
  readonly done: boolean;

  /** Rank of the item in the checklist, from 0. */
  readonly position: number;
  // #endregion
}
