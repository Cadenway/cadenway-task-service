import type { ImportReadingOptions } from '../../value-objects/import/import-reading-options.value-object.js';
import type { SourceChecklistItem } from '../../value-objects/import/source-checklist-item.value-object.js';
import type { SourceComment } from '../../value-objects/import/source-comment.value-object.js';
import type { SourceItem } from '../../value-objects/import/source-item.value-object.js';
import type { SourcePerson } from '../../value-objects/import/source-person.value-object.js';
import type { SourceReading } from '../../value-objects/import/source-reading.value-object.js';
import type { ReadCell } from '../../value-objects/import/read-cell.value-object.js';
import { MAX_SOURCE_RECORDS } from './csv-reader.policy.js';
import { MAX_CHECKLIST_ITEMS, MAX_IMPORT_COMMENTS } from './import-bounds.policy.js';
import { instantDate } from './import-cell.policy.js';
import { boundedCell } from './import-text.policy.js';
import { MAX_LIST_NAME_LENGTH, MAX_VALUE_LENGTH } from './tabular-reader.policy.js';

/**
 * Labels and members of a card the reader keeps: more than a task holds (20), so the plan still
 * reports `label-limit` and `assignee-limit`, but bounded whatever the export holds.
 */
const MAX_CARD_VALUES: number = 64;

/** A JSON object of the export, its members unknown until read. */
type JsonObject = Readonly<Record<string, unknown>>;

/** The object, or `null` for anything else. */
function objectOf(value: unknown): JsonObject | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonObject)
    : null;
}

/** The objects of an array member, anything else dropped. */
function objectsOf(value: unknown): readonly JsonObject[] {
  return Array.isArray(value)
    ? value.map(objectOf).filter((item): item is JsonObject => item !== null)
    : [];
}

/** A string member without U+0000, which PostgreSQL cannot store, or `null`. */
function textOf(value: unknown): string | null {
  return typeof value === 'string' ? value.replaceAll('\u0000', '') : null;
}

/** A position member, `Infinity` when missing so unplaced cards come last. */
function positionOf(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : Number.POSITIVE_INFINITY;
}

/** A due or start instant of a card as a calendar date in the import's time zone. */
function dateOf(value: unknown, timeZone: string): ReadCell<string> {
  const instant = textOf(value);
  if (instant === null || instant.trim() === '') return { value: null, unreadable: false };
  const date = instantDate(instant, timeZone);
  return date === null ? { value: null, unreadable: true } : { value: date, unreadable: false };
}

/** A member of the board as the person of the import: `username`, and the full name shown. */
function personOf(member: JsonObject | null): SourcePerson | null {
  const value = boundedCell(textOf(member?.username), MAX_VALUE_LENGTH);
  if (value === null) return null;
  return {
    value,
    displayName: boundedCell(textOf(member?.fullName), MAX_VALUE_LENGTH),
    email: null,
  };
}

/** Sorts by position, then by the order of the export for equal positions. */
function byPosition(left: JsonObject, right: JsonObject): number {
  return positionOf(left.pos) - positionOf(right.pos);
}

/**
 * Whether a parsed JSON value is a Trello board export ("Menu", "Imprimer, exporter et
 * partager", "Exporter au format JSON"): an object with the arrays `lists` and `cards`.
 */
function isBoard(value: unknown): value is JsonObject {
  const board = objectOf(value);
  return board !== null && Array.isArray(board.lists) && Array.isArray(board.cards);
}

/**
 * Reads the JSON export of one Trello board ("Trello" of `openapi/public/imports.yaml`): one list
 * named after the board; each card a task, in list then card position order, its list name as
 * the source status; labels (an unnamed one takes its color name), members by `username`, due
 * and start dates in the import's time zone, the items of every checklist in order (ticked when
 * complete), `commentCard` actions oldest first, attachments counted. A card that is archived,
 * or on an archived list, is skipped (`archived`); a card without a name (`name-missing`).
 *
 * @returns The document, or `file-unreadable` for text that is not JSON and
 * `format-unrecognized` for JSON that is not a board export.
 */
export function readTrello(text: string, options: ImportReadingOptions): SourceReading {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { kind: 'failed', failure: 'file-unreadable' };
  }
  if (!isBoard(parsed)) return { kind: 'failed', failure: 'format-unrecognized' };
  const board = parsed;
  if (Array.isArray(board.cards) && board.cards.length > MAX_SOURCE_RECORDS) {
    return { kind: 'failed', failure: 'task-limit-exceeded' };
  }
  const boardRef = boundedCell(textOf(board.id), MAX_VALUE_LENGTH) ?? 'trello';
  const boardName = boundedCell(textOf(board.name), MAX_LIST_NAME_LENGTH) ?? 'Trello';

  const lists = new Map<string, JsonObject>();
  for (const list of objectsOf(board.lists)) {
    const id = textOf(list.id);
    if (id !== null) lists.set(id, list);
  }
  const listOrder = new Map(
    [...lists.values()].sort(byPosition).map((list, index) => [textOf(list.id) ?? '', index]),
  );
  const members = new Map<string, SourcePerson>();
  for (const member of objectsOf(board.members)) {
    const id = textOf(member.id);
    const person = personOf(member);
    if (id !== null && person !== null) members.set(id, person);
  }
  const boardLabels = new Map<string, JsonObject>();
  for (const label of objectsOf(board.labels)) {
    const id = textOf(label.id);
    if (id !== null) boardLabels.set(id, label);
  }
  const checklists = new Map<string, JsonObject[]>();
  for (const checklist of objectsOf(board.checklists)) {
    const card = textOf(checklist.idCard);
    if (card === null) continue;
    const groups = checklists.get(card);
    if (groups === undefined) checklists.set(card, [checklist]);
    else groups.push(checklist);
  }
  // The comments are kept in place, per card, while the import has room for them (20,000);
  // the others are only counted, before anything is sorted. Only a card the import keeps spends
  // that budget: the comments of an archived card, of a card of an archived list, of a card without
  // a name or of a card the export does not hold are not read.
  const eligible = new Set<string>();
  for (const card of objectsOf(board.cards)) {
    const id = textOf(card.id);
    const list = lists.get(textOf(card.idList) ?? '');
    const archived = card.closed === true || list?.closed === true;
    if (id !== null && !archived && (textOf(card.name) ?? '').trim() !== '') eligible.add(id);
  }
  const comments = new Map<string, { at: number; comment: SourceComment }[]>();
  const omittedComments = new Map<string, number>();
  let kept = 0;
  for (const action of objectsOf(board.actions)) {
    if (textOf(action.type) !== 'commentCard') continue;
    const data = objectOf(action.data);
    const card = textOf(objectOf(data?.card)?.id);
    const body = textOf(data?.text);
    if (card === null || body === null || !eligible.has(card)) continue;
    if (kept === MAX_IMPORT_COMMENTS) {
      omittedComments.set(card, (omittedComments.get(card) ?? 0) + 1);
      continue;
    }
    kept += 1;
    const date = textOf(action.date);
    const at = date === null ? Number.NaN : Date.parse(date);
    const entry = {
      at: Number.isNaN(at) ? Number.POSITIVE_INFINITY : at,
      comment: {
        author: personOf(objectOf(action.memberCreator)),
        date: date === null ? null : instantDate(date, options.timeZone),
        text: body,
      },
    };
    const cardComments = comments.get(card);
    if (cardComments === undefined) comments.set(card, [entry]);
    else cardComments.push(entry);
  }
  const cards = objectsOf(board.cards)
    .map((card, order) => ({ card, order }))
    .sort((left, right) => {
      const leftList = listOrder.get(textOf(left.card.idList) ?? '');
      const rightList = listOrder.get(textOf(right.card.idList) ?? '');
      return (
        (leftList ?? Number.POSITIVE_INFINITY) - (rightList ?? Number.POSITIVE_INFINITY) ||
        byPosition(left.card, right.card) ||
        left.order - right.order
      );
    })
    .map(({ card }) => card);

  const items: SourceItem[] = cards.map((card): SourceItem => {
    const id = textOf(card.id) ?? '';
    const list = lists.get(textOf(card.idList) ?? '');
    const name = textOf(card.name) ?? '';
    const archived = card.closed === true || list?.closed === true;
    const labels = (
      objectsOf(card.labels).length > 0
        ? objectsOf(card.labels)
        : (Array.isArray(card.idLabels) ? card.idLabels : [])
            .slice(0, MAX_CARD_VALUES)
            .map((labelId: unknown) => boardLabels.get(textOf(labelId) ?? ''))
            .filter((label): label is JsonObject => label !== undefined)
    ).slice(0, MAX_CARD_VALUES);
    const assignees: SourcePerson[] = [];
    for (const memberId of Array.isArray(card.idMembers)
      ? card.idMembers.slice(0, MAX_CARD_VALUES)
      : []) {
      const person = members.get(textOf(memberId) ?? '');
      if (person !== undefined && !assignees.some((known) => known.value === person.value)) {
        assignees.push(person);
      }
    }
    const checklist: SourceChecklistItem[] = (checklists.get(id) ?? [])
      .sort(byPosition)
      .flatMap((group) =>
        [...objectsOf(group.checkItems)].sort(byPosition).map((item) => ({
          text: textOf(item.name) ?? '',
          done: textOf(item.state) === 'complete',
        })),
      )
      .slice(0, MAX_CHECKLIST_ITEMS + 1);
    const description = textOf(card.desc);
    const attachments = Array.isArray(card.attachments)
      ? card.attachments.length
      : Number(objectOf(card.badges)?.attachments ?? 0) || 0;
    return {
      sourceRef:
        boundedCell(textOf(card.shortLink), MAX_VALUE_LENGTH) ??
        boundedCell(id, MAX_VALUE_LENGTH) ??
        '',
      line: null,
      listRef: boardRef,
      sourceId: null,
      parentSourceId: null,
      name,
      description: description === null || description.trim() === '' ? null : description,
      status: boundedCell(textOf(list?.name), MAX_VALUE_LENGTH),
      statusCategory: null,
      resolution: null,
      priority: null,
      assignees,
      labels: labels
        .map(
          (label) => boundedCell(textOf(label.name), 255) ?? boundedCell(textOf(label.color), 255),
        )
        .filter((label): label is string => label !== null),
      dueDate: dateOf(card.due, options.timeZone),
      startDate: dateOf(card.start, options.timeZone),
      estimateMinutes: { value: null, unreadable: false },
      checklist,
      comments: (comments.get(id) ?? [])
        .sort((left, right) => left.at - right.at)
        .map((entry) => entry.comment),
      omittedComments: omittedComments.get(id) ?? 0,
      attachmentCount: Math.max(0, Math.trunc(attachments)),
      skip: archived ? 'archived' : name.trim() === '' ? 'name-missing' : null,
    };
  });
  return {
    kind: 'read',
    document: { lists: [{ sourceRef: boardRef, name: boardName }], items, columns: [] },
  };
}
