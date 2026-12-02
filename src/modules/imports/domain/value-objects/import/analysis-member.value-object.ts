/** A distinct person of the source with their counts (`ImportSourceMember`). */
export interface AnalysisMember {
  // #region Properties
  /** Key to send back in `memberMapping`. */
  readonly value: string;

  /** Name shown in the source, when the file gives one. */
  readonly displayName: string | null;

  /** E-mail address, when the file holds one. */
  readonly email: string | null;

  /** Tasks this person is assigned to. */
  readonly taskCount: number;

  /** Comments this person wrote. */
  readonly commentCount: number;
  // #endregion
}
