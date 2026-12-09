export const MAX_LIST_NAME_LENGTH = 80;

/** English name of the list created with every space (`SpaceCreation.language`). */
export const FIRST_LIST_NAME = 'First list';

/** English suffix of a duplicated list (`POST /v1/lists/{listId}/duplicate`). */
export const LIST_COPY_SUFFIX = ' (copy)';

/**
 * The name of a copy: the source clipped by Unicode code points so that the name with `suffix`
 * keeps the normal list name bound.
 */
export function copiedListName(source: string, suffix: string): string {
  return (
    Array.from(source)
      .slice(0, MAX_LIST_NAME_LENGTH - Array.from(suffix).length)
      .join('') + suffix
  );
}
