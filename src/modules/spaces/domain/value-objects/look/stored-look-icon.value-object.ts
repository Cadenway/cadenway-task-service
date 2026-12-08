/**
 * Type StoredLookIcon
 *
 * @description
 * The icon a stored space or list holds: a `LookIcon`, or the raw key a later release stored, which
 * this release does not know. The set of icons only grows (`LookIcon` is an `x-extensible-enum` in
 * `openapi/internal/task-service.yaml`, and the `Icon` of `asyncapi/task-service.yaml` is an open
 * string), so a rollback or a rolling deploy meets such keys. A stored key is read, written back
 * and published as it is; only the commands that set an icon check it against `LOOK_ICONS`.
 */
export type StoredLookIcon = string;
