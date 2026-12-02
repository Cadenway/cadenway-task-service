import {
  JIRA_ONLY_FIELDS,
  REPEATABLE_FIELDS,
} from '../../value-objects/import/import-field.value-object.js';
import type { ColumnField } from '../../value-objects/import/column-field.value-object.js';
import type { ImportAnalysis } from '../../value-objects/import/import-analysis.value-object.js';
import type { ImportField } from '../../value-objects/import/import-field.value-object.js';
import type { ImportMapping } from '../../value-objects/import/import-mapping.value-object.js';
import type { ImportSource } from '../../value-objects/import/import-source.value-object.js';
import type { ImportSpaceStatuses } from '../../value-objects/import/import-space-statuses.value-object.js';
import type { ImportStatusKey } from '../../value-objects/import/import-status-key.value-object.js';
import type { MappingIssue } from '../../value-objects/import/mapping-issue.value-object.js';
import type { SourceColumn } from '../../value-objects/import/source-column.value-object.js';

/**
 * Checks the fields of a column re-analysis (`ImportColumns` of `openapi/public/imports.yaml`):
 * refused for a `trello` import; each index must be one of `analysis.columns` and given once;
 * exactly one column carries `name`; only `labels` and `comment` go to several columns; the
 * Jira-only fields are refused for a `csv` import.
 *
 * @returns The issues, empty when the mapping is accepted.
 */
export function checkColumnMapping(
  source: ImportSource,
  columns: readonly SourceColumn[],
  mapping: readonly ColumnField[],
): readonly MappingIssue[] {
  if (source === 'trello') {
    return [
      {
        path: '/columnMapping',
        code: 'columns-not-applicable',
        message: 'A Trello import has no columns to map.',
      },
    ];
  }
  const issues: MappingIssue[] = [];
  const indexes = new Set<number>();
  const fields = new Set<ImportField>();
  mapping.forEach(({ index, field }, position) => {
    const path = `/columnMapping/${String(position)}`;
    if (!columns.some((column) => column.index === index)) {
      issues.push({
        path: `${path}/index`,
        code: 'unknown-index',
        message: 'No column has this index.',
      });
    } else if (indexes.has(index)) {
      issues.push({
        path: `${path}/index`,
        code: 'duplicate-index',
        message: 'This column is given twice.',
      });
    }
    indexes.add(index);
    if (source === 'csv' && JIRA_ONLY_FIELDS.includes(field)) {
      issues.push({
        path: `${path}/field`,
        code: 'field-not-allowed',
        message: 'This field is read from Jira exports only.',
      });
    } else if (fields.has(field) && !REPEATABLE_FIELDS.includes(field)) {
      issues.push({
        path: `${path}/field`,
        code: 'duplicate-field',
        message: 'Only labels and comment may be given to several columns.',
      });
    }
    fields.add(field);
  });
  if (!fields.has('name')) {
    issues.push({
      path: '/columnMapping',
      code: 'name-required',
      message: 'One column must carry name.',
    });
  }
  return issues;
}

/** Whether a column mapping reads every column as the current analysis already does. */
export function sameColumnFields(
  columns: readonly SourceColumn[],
  mapping: readonly ColumnField[],
): boolean {
  const current = columns.filter((column) => column.field !== null);
  return (
    current.length === mapping.length &&
    current.every((column) =>
      mapping.some((entry) => entry.index === column.index && entry.field === column.field),
    )
  );
}

/**
 * Checks the mapping of `start` against the current analysis (`ImportStart`): every value must be
 * one of `analysis.statuses` or `analysis.members`, and appear once.
 *
 * @returns The issues, empty when the mapping is accepted.
 */
export function checkStartMapping(
  analysis: ImportAnalysis,
  mapping: ImportMapping,
): readonly MappingIssue[] {
  const issues: MappingIssue[] = [];
  const check = (
    member: 'statusMapping' | 'memberMapping',
    values: readonly string[],
    known: ReadonlySet<string>,
  ): void => {
    const seen = new Set<string>();
    values.forEach((value, position) => {
      const path = `/${member}/${String(position)}/value`;
      if (!known.has(value)) {
        issues.push({ path, code: 'unknown-value', message: 'This value is not in the analysis.' });
      } else if (seen.has(value)) {
        issues.push({ path, code: 'duplicate-value', message: 'This value is mapped twice.' });
      }
      seen.add(value);
    });
  };
  check(
    'statusMapping',
    mapping.statusMapping.map((entry) => entry.value),
    new Set(analysis.statuses.map((status) => status.value)),
  );
  check(
    'memberMapping',
    mapping.memberMapping.map((entry) => entry.value),
    new Set(analysis.members.map((member) => member.value)),
  );
  return issues;
}

/**
 * The mapped statuses the space no longer uses (`422 import.status-hidden`): the hidden keys and
 * the source values mapped to them, in mapping order.
 */
export function hiddenMappedStatuses(
  mapping: ImportMapping,
  statuses: ImportSpaceStatuses,
): { readonly statuses: readonly ImportStatusKey[]; readonly values: readonly string[] } {
  const hidden = mapping.statusMapping.filter((entry) => statuses[entry.status].hidden);
  return {
    statuses: [...new Set(hidden.map((entry) => entry.status))],
    values: hidden.map((entry) => entry.value),
  };
}

/**
 * Whether two `start` bodies are the same mapping, whatever the order of their pairs: a repeated
 * start with the same body answers the current import, another one `import.already-started`.
 */
export function sameMapping(left: ImportMapping, right: ImportMapping): boolean {
  const key = (mapping: ImportMapping): string =>
    JSON.stringify([
      mapping.statusMapping.map((entry) => `${entry.value}\u0000${entry.status}`).sort(),
      mapping.memberMapping
        .map((entry) => `${entry.value}\u0000${entry.userId.toLowerCase()}`)
        .sort(),
    ]);
  return key(left) === key(right);
}
