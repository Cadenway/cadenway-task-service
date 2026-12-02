import type { ImportDateOrder } from '../../value-objects/import/import-date-order.value-object.js';
import type { ImportPriority } from '../../value-objects/import/import-priority.value-object.js';
import type { ImportSource } from '../../value-objects/import/import-source.value-object.js';
import type { ReadCell } from '../../value-objects/import/read-cell.value-object.js';
import { foldText } from './import-text.policy.js';

/** Largest estimate in whole minutes (`EstimateMinutes` of the task contract). */
export const MAX_ESTIMATE_MINUTES: number = 60_000;

/** An empty cell: no value, nothing to report. */
const EMPTY: ReadCell<never> = Object.freeze({ value: null, unreadable: false });

/** A cell that holds something that cannot be read. */
const UNREADABLE: ReadCell<never> = Object.freeze({ value: null, unreadable: true });

/** Month names of Jira exports, English and French, folded, without a trailing period. */
const MONTHS: ReadonlyMap<string, number> = new Map<string, number>([
  ...(
    [
      ['jan', 'january', 'janv', 'janvier'],
      ['feb', 'february', 'fev', 'fevr', 'fevrier'],
      ['mar', 'march', 'mars'],
      ['apr', 'april', 'avr', 'avril'],
      ['may', 'mai'],
      ['jun', 'june', 'juin'],
      ['jul', 'july', 'juil', 'juillet'],
      ['aug', 'august', 'aout'],
      ['sep', 'sept', 'september', 'septembre'],
      ['oct', 'october', 'octobre'],
      ['nov', 'november', 'novembre'],
      ['dec', 'december', 'decembre'],
    ] as const
  ).flatMap((names, index): [string, number][] => names.map((name) => [name, index + 1])),
]);

/** A time after a date, as Jira and spreadsheets write it; ignored for a calendar date. */
const TIME = String.raw`(?:[ T]+\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?\s*(?:[AaPp]\.?[Mm]\.?)?)?`;

/** ISO 8601 date, with an optional time and offset. */
const ISO = new RegExp(
  String.raw`^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?)?$`,
  'iu',
);

/** A date with a month name: `12/Nov/26`, `12-nov.-2026`, `12 novembre 2026`. */
const NAMED = new RegExp(
  String.raw`^(\d{1,2})[/\-. ]+([^\d\s/\-]+?)\.?[/\-. ]+(\d{4}|\d{2})${TIME}$`,
  'u',
);

/** A numeric date: `03/11/2026`, `3.11.26`, `2026/11/03`. */
const NUMERIC = new RegExp(String.raw`^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4}|\d{2})${TIME}$`, 'u');
const NUMERIC_YEAR_FIRST = new RegExp(String.raw`^(\d{4})[/.](\d{1,2})[/.](\d{1,2})${TIME}$`, 'u');

/** Formatters by time zone: building one is the expensive part of a conversion. */
const formatters = new Map<string, Intl.DateTimeFormat>();

/** The formatter that writes an instant as `YYYY-MM-DD` in a time zone. */
function formatterOf(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

/**
 * Whether the runtime knows an IANA time zone (`ImportCreation.timeZone`: an unknown zone answers
 * `400 request.invalid`).
 */
export function isKnownTimeZone(timeZone: string): boolean {
  if (timeZone.trim() === '' || timeZone.length > 64) return false;
  try {
    formatterOf(timeZone);
    return true;
  } catch {
    return false;
  }
}

/** Writes a calendar date as `YYYY-MM-DD`, or `null` when it does not exist. */
function calendarDate(year: number, month: number, day: number): string | null {
  if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1) return null;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;
  if (day > days) return null;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * The calendar date of an instant in a time zone ("Due date, start date ... calendar dates in
 * `timeZone`", "Trello" of `openapi/public/imports.yaml`).
 *
 * @returns `YYYY-MM-DD`, or `null` for an instant that cannot be read.
 */
export function instantDate(instant: string, timeZone: string): string | null {
  const time = Date.parse(instant);
  if (Number.isNaN(time)) return null;
  const parts = formatterOf(timeZone).formatToParts(new Date(time));
  const part = (type: string): number =>
    Number(parts.find((candidate) => candidate.type === type)?.value);
  return calendarDate(part('year'), part('month'), part('day'));
}

/** A two-digit year is of this century. */
function fullYear(text: string): number {
  return text.length === 2 ? 2000 + Number(text) : Number(text);
}

/**
 * Reads a date cell of a `jira` or `csv` file ("Dates are ISO 8601 or numeric in `dateOrder`",
 * "Generic CSV"; "Jira dates with a month name are unambiguous", `ImportDateOrder`). An ISO
 * instant with an offset is turned into the date of `timeZone`; any time without an offset is
 * dropped.
 */
export function readDateCell(
  cell: string | null,
  dateOrder: ImportDateOrder,
  timeZone: string,
): ReadCell<string> {
  const text = cell?.trim() ?? '';
  if (text === '') return EMPTY;
  const iso = ISO.exec(text);
  if (iso !== null) {
    const [, year = '', month = '', day = '', hours = '00', minutes = '00', seconds, offset] = iso;
    const local = calendarDate(Number(year), Number(month), Number(day));
    const zone =
      offset === undefined || offset.toUpperCase() === 'Z'
        ? 'Z'
        : `${offset.slice(0, 3)}:${offset.slice(-2)}`;
    const date =
      offset === undefined || local === null
        ? local
        : instantDate(`${local}T${hours}:${minutes}:${seconds ?? '00'}${zone}`, timeZone);
    return date === null ? UNREADABLE : { value: date, unreadable: false };
  }
  const named = NAMED.exec(text);
  if (named !== null) {
    const [, day = '', name = '', year = ''] = named;
    const month = MONTHS.get(foldText(name).replace(/\.$/u, ''));
    const date = month === undefined ? null : calendarDate(fullYear(year), month, Number(day));
    return date === null ? UNREADABLE : { value: date, unreadable: false };
  }
  const yearFirst = NUMERIC_YEAR_FIRST.exec(text);
  if (yearFirst !== null) {
    const [, year = '', month = '', day = ''] = yearFirst;
    const date = calendarDate(Number(year), Number(month), Number(day));
    return date === null ? UNREADABLE : { value: date, unreadable: false };
  }
  const numeric = NUMERIC.exec(text);
  if (numeric !== null) {
    const [, first = '', second = '', year = ''] = numeric;
    const [day, month] = dateOrder === 'day-first' ? [first, second] : [second, first];
    const date = calendarDate(fullYear(year), Number(month), Number(day));
    return date === null ? UNREADABLE : { value: date, unreadable: false };
  }
  return UNREADABLE;
}

/** An estimate cell of a `csv` file: minutes (`90`) or hours and minutes (`1h30`, `2 h`, `45 min`). */
const CSV_ESTIMATE =
  /^(?:(\d+(?:[.,]\d+)?)\s*h(?:ours?|eures?)?)?\s*(?:(\d+)\s*(?:m|mn|mins?|minutes?)?)?$/iu;

/**
 * Reads an estimate cell ("Original Estimate: Seconds rounded up to minutes, 60,000 at most" for
 * `jira`; minutes or hours and minutes for `csv`). A value of zero is no estimate; a value above
 * 60,000 minutes cannot be stored and leaves the field empty (`estimate-unreadable`).
 */
export function readEstimateCell(cell: string | null, source: ImportSource): ReadCell<number> {
  const text = cell?.trim() ?? '';
  if (text === '') return EMPTY;
  let minutes: number;
  if (source === 'jira') {
    if (!/^\d{1,12}$/u.test(text)) return UNREADABLE;
    minutes = Math.ceil(Number(text) / 60);
  } else {
    const match = CSV_ESTIMATE.exec(text);
    const [, hours, rest] = match ?? [];
    if (match === null || (hours === undefined && rest === undefined)) return UNREADABLE;
    minutes = Math.round(Number((hours ?? '0').replace(',', '.')) * 60) + Number(rest ?? '0');
  }
  if (!Number.isSafeInteger(minutes) || minutes > MAX_ESTIMATE_MINUTES) return UNREADABLE;
  return minutes === 0 ? EMPTY : { value: minutes, unreadable: false };
}

/** Jira priorities, and for `csv` the Cadenway keys themselves ("Priority", "Jira"). */
const PRIORITIES: ReadonlyMap<string, ImportPriority> = new Map<string, ImportPriority>([
  ['highest', 'urgente'],
  ['blocker', 'urgente'],
  ['critical', 'urgente'],
  ['high', 'haute'],
  ['major', 'haute'],
  ['medium', 'moyenne'],
  ['normal', 'moyenne'],
  ['low', 'basse'],
  ['lowest', 'basse'],
  ['minor', 'basse'],
  ['trivial', 'basse'],
]);

/** The French keys a `csv` file may also give. */
const CSV_PRIORITIES: ReadonlyMap<string, ImportPriority> = new Map<string, ImportPriority>([
  ['urgente', 'urgente'],
  ['haute', 'haute'],
  ['moyenne', 'moyenne'],
  ['basse', 'basse'],
]);

/**
 * Maps a source priority: `null` for an empty cell, `unmatched` for a value of neither table
 * (created as `moyenne`, `priority-unmatched`).
 */
export function readPriority(
  value: string | null,
  source: ImportSource,
): ImportPriority | 'unmatched' | null {
  if (value === null || value.trim() === '') return null;
  const key = foldText(value);
  return (
    PRIORITIES.get(key) ?? (source === 'csv' ? CSV_PRIORITIES.get(key) : undefined) ?? 'unmatched'
  );
}

/** Splits a cell of several values separated by `,` or `;`, trimmed, empty ones dropped. */
export function splitValues(cell: string | null): readonly string[] {
  if (cell === null) return [];
  return cell
    .split(/[,;]/u)
    .map((part) => part.trim())
    .filter((part) => part !== '');
}
