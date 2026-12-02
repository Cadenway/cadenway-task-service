/**
 * Folds a value for a comparison "without regard to case, accents and surrounding spaces"
 * (`openapi/public/imports.yaml`, "Statuses" and "Generic CSV"): Unicode compatibility
 * decomposition without combining marks, lower case, typographic apostrophes as `'`, inner runs of
 * spaces as one space, trimmed.
 */
export function foldText(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .replace(/[‘’ʼ]/gu, "'")
    .toLowerCase()
    .replace(/\s+/gu, ' ')
    .trim();
}

/** Counts the Unicode code points of a text, the unit of every length bound of a task. */
export function codePointLength(text: string): number {
  let length = 0;
  for (let index = 0; index < text.length; index += 1) {
    const unit = text.charCodeAt(index);
    // A trailing surrogate belongs to the code point its leading surrogate started.
    if (unit < 0xdc00 || unit > 0xdfff) length += 1;
  }
  return length;
}

/**
 * Keeps the first `max` Unicode code points of a text, so a cut never splits a surrogate pair.
 *
 * @returns The text itself when it is short enough.
 */
export function cutCodePoints(text: string, max: number): string {
  if (text.length <= max) return text;
  let kept = 0;
  let end = 0;
  for (const point of text) {
    if (kept === max) break;
    kept += 1;
    end += point.length;
  }
  return text.slice(0, end);
}

/**
 * Trims a cell and bounds it to `max` code points, then trims again what the cut left; `null` for
 * a cell empty once trimmed.
 */
export function boundedCell(value: string | null | undefined, max: number): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  if (trimmed === '') return null;
  return cutCodePoints(trimmed, max).trim();
}

/** Whether a cell is shaped like an e-mail address, the only person data a CSV file can give. */
export function looksLikeEmail(value: string): boolean {
  return value.length <= 254 && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/u.test(value);
}
