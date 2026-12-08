/**
 * Type LookIcon
 *
 * @description
 * A selectable space or list icon from `LookIcon` in the shared `components/task.yaml` contract.
 * A resource without an explicit icon carries `null` instead. Commands that set an icon accept only\n * these keys; see StoredLookIcon for what a stored resource may hold.
 */
export type LookIcon =
  | 'rocket'
  | 'paint'
  | 'megaphone'
  | 'gear'
  | 'code'
  | 'bug'
  | 'lightning'
  | 'target'
  | 'flag'
  | 'briefcase'
  | 'chart'
  | 'users'
  | 'book'
  | 'cube'
  | 'headset'
  | 'globe'
  | 'star'
  | 'buildings'
  | 'calendar'
  | 'bar-chart'
  | 'check-square'
  | 'clipboard'
  | 'credit-card'
  | 'document'
  | 'gauge'
  | 'house'
  | 'kanban'
  | 'key'
  | 'lifebuoy'
  | 'lock'
  | 'plug'
  | 'pulse'
  | 'shield'
  | 'table'
  | 'user-circle';

/**
 * Constant LOOK_ICONS
 *
 * @description
 * The icon keys in contract order, shared by aggregate validation and persistence.
 *
 * @type {readonly LookIcon[]}
 */
export const LOOK_ICONS: readonly LookIcon[] = Object.freeze([
  'rocket',
  'paint',
  'megaphone',
  'gear',
  'code',
  'bug',
  'lightning',
  'target',
  'flag',
  'briefcase',
  'chart',
  'users',
  'book',
  'cube',
  'headset',
  'globe',
  'star',
  'buildings',
  'calendar',
  'bar-chart',
  'check-square',
  'clipboard',
  'credit-card',
  'document',
  'gauge',
  'house',
  'kanban',
  'key',
  'lifebuoy',
  'lock',
  'plug',
  'pulse',
  'shield',
  'table',
  'user-circle',
]);
