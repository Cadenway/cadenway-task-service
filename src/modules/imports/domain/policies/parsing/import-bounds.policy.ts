/** Comments of one import at most, the rest dropped (`comment-limit`, "Bounds"). */
export const MAX_IMPORT_COMMENTS: number = 20_000;

/** Items of a checklist at most (`checklist-limit`). */
export const MAX_CHECKLIST_ITEMS: number = 100;

/**
 * Takes the comments of an item while the import still has room for them: the readers stop
 * keeping comments once 20,000 are kept, and only count the others, so a file of many comments
 * never becomes a large document.
 *
 * @returns The comments kept and how many were left out.
 */
export function takeComments<TComment>(
  comments: readonly TComment[],
  budget: { remaining: number },
): { readonly kept: readonly TComment[]; readonly omitted: number } {
  const kept = comments.slice(0, Math.max(0, budget.remaining));
  budget.remaining -= kept.length;
  return { kept, omitted: comments.length - kept.length };
}
