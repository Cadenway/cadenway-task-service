import { cutCodePoints } from '../parsing/import-text.policy.js';
import type { ReportEntry } from '../../value-objects/import/report-entry.value-object.js';

/** Characters of a `sourceRef` cell before it is encoded. */
const MAX_SOURCE_REF: number = 255;

/** The header of the report ("`sourceRef;line;outcome;code;taskKey`"). */
const HEADER: string = 'sourceRef;line;outcome;code;taskKey';

/** The byte order mark that opens the report, U+FEFF. */
const BYTE_ORDER_MARK: string = String.fromCharCode(0xfeff);

/** The first characters a spreadsheet reads as the start of a formula. */
const FORMULA_STARTS: ReadonlySet<string> = new Set(['=', '+', '-', '@', '\t', '\r']);

/** A C0 or C1 control character, or DEL, other than tab and carriage return (step 1). */
function isRemovedControl(character: string): boolean {
  const code = character.codePointAt(0) ?? 0;
  if (character === '\t' || character === '\r') return false;
  return code <= 0x1f || (code >= 0x7f && code <= 0x9f);
}

/**
 * Encodes a `sourceRef` cell so a spreadsheet opening the report never reads it as a formula
 * ("Spreadsheet-safe cells" of `GET /v1/imports/{importId}/report`): cut to 255 characters, then
 * (1) the control characters U+0000 to U+001F, U+007F and U+0080 to U+009F removed except tab and
 * carriage return, (2) a single quote put before a text that starts with `=`, `+`, `-`, `@`, tab
 * or carriage return, (3) the remaining tabs and carriage returns removed, (4) the text enclosed
 * in double quotes, each inner double quote doubled (RFC 4180). Removing the other control
 * characters first keeps a hidden leading character from hiding a formula from step 2.
 */
export function encodeSourceRefCell(sourceRef: string): string {
  let visible = '';
  for (const character of cutCodePoints(sourceRef, MAX_SOURCE_REF)) {
    if (!isRemovedControl(character)) visible += character;
  }
  const guarded = FORMULA_STARTS.has(visible.charAt(0)) ? `'${visible}` : visible;
  return `"${guarded.replaceAll('\t', '').replaceAll('\r', '').replaceAll('"', '""')}"`;
}

/**
 * Writes the report of a completed import: a UTF-8 CSV with a byte order mark, `;` separated,
 * LF line ends, under the header `sourceRef;line;outcome;code;taskKey`, one row per entry in
 * source order. Only `sourceRef` copies text from the file; the other cells come from closed sets
 * Cadenway produces and are written bare.
 */
export function renderReport(entries: Iterable<ReportEntry>): string {
  const lines: string[] = [`${BYTE_ORDER_MARK}${HEADER}`];
  for (const entry of entries) {
    lines.push(
      [
        encodeSourceRefCell(entry.sourceRef),
        entry.line === null ? '' : String(entry.line),
        entry.outcome,
        entry.code ?? '',
        entry.taskKey ?? '',
      ].join(';'),
    );
  }
  return `${lines.join('\n')}\n`;
}
