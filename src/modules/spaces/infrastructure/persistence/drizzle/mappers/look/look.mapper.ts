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
 * row. The row itself is untouched by a read; a later write of the same space or list by this
 * release stores `null` in its place, because the write persists the whole snapshot.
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
