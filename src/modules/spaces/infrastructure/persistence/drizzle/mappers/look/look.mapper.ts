import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

import type { LookColor } from '../../../../../domain/value-objects/look/look-color.value-object.js';
import { LOOK_COLORS } from '../../../../../domain/value-objects/look/look-color.value-object.js';
import type { LookIcon } from '../../../../../domain/value-objects/look/look-icon.value-object.js';
import { LOOK_ICONS } from '../../../../../domain/value-objects/look/look-icon.value-object.js';

/**
 * Function toLookColor
 *
 * @description
 * Narrows a stored color to the palette. The column is plain `text` (the domain validates the
 * palette), so a value outside it means the row was written by something else than this service.
 *
 * @param {string} value - The stored color.
 * @returns {LookColor} The color.
 * @throws {Error} When the value is not a color of the palette.
 */
export function toLookColor(value: string): LookColor {
  const color: LookColor | undefined = LOOK_COLORS.find(
    (candidate: LookColor): boolean => candidate === value,
  );
  if (color === undefined) {
    throw new Error('A stored color is outside the palette.');
  }
  return color;
}

/**
 * Function toLookIcon
 *
 * @description
 * Narrows a stored icon to the icon set; `null` stays `null` (no icon).
 *
 * A key outside the set reads as `null`, the caller's default appearance, instead of failing the
 * whole read. The icon `CHECK` constraints only ever widen (expand/contract), so a row written by a
 * later release can carry a key this release does not know: before this fallback, the release
 * previous to `0031_expand_look_icons.sql` answered 500 for every read and write that loaded such a
 * row. The stored key is not lost: `storedLookIcon` keeps it through the writes that do not
 * change the icon.
 *
 * @param {string | null} value - The stored icon.
 * @returns {LookIcon | null} The icon, or `null` when none is stored or the key is unknown here.
 */
export function toLookIcon(value: string | null): LookIcon | null {
  if (value === null) {
    return null;
  }
  const icon: LookIcon | undefined = LOOK_ICONS.find(
    (candidate: LookIcon): boolean => candidate === value,
  );
  return icon ?? null;
}

/**
 * Function storedLookIcon
 *
 * @description
 * The value of the `icon` column of an `UPDATE` that writes a whole space or list. The aggregate
 * reads a key this release does not know as `null` (`toLookIcon`), so writing its snapshot back
 * would erase the key a later release stored. This keeps the stored key while the snapshot icon is
 * `null` and the stored one is outside `LOOK_ICONS`; any icon of the set replaces it, and `null`
 * still clears a key of the set. The caller sees `null` for such a row, so clearing it is a no-op
 * for them. The statement runs on the row the caller locked, so the stored value it compares with
 * is the one the aggregate was read from.
 *
 * @param {AnyPgColumn} column - The `icon` column of the table being updated.
 * @param {LookIcon | null} icon - The icon of the snapshot to write.
 * @returns {SQL} The expression to assign to the column.
 */
export function storedLookIcon(column: AnyPgColumn, icon: LookIcon | null): SQL {
  const known: SQL = sql.join(
    LOOK_ICONS.map((key: LookIcon): SQL => sql`${key}`),
    sql`, `,
  );
  return sql`case when ${icon}::text is null and ${column} is not null and ${column} not in (${known}) then ${column} else ${icon}::text end`;
}
