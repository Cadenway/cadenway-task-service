import type { LookIcon } from '../../value-objects/look/look-icon.value-object.js';
import { LOOK_ICONS } from '../../value-objects/look/look-icon.value-object.js';
import type { StoredLookIcon } from '../../value-objects/look/stored-look-icon.value-object.js';

/**
 * Function isLookIcon
 *
 * @description
 * Whether a stored icon is one of `LOOK_ICONS`: a command that gives an icon to a new resource
 * (a copy of a list) passes on the icons it knows and leaves out a key of a later release.
 *
 * @param {StoredLookIcon | null} icon - The stored icon.
 * @returns {boolean} `true` for a key of `LOOK_ICONS`.
 */
export function isLookIcon(icon: StoredLookIcon | null): icon is LookIcon {
  return icon !== null && LOOK_ICONS.some((candidate: LookIcon): boolean => candidate === icon);
}
