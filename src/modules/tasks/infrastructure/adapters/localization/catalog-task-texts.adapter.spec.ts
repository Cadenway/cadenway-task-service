import { describe, expect, it } from 'vitest';

import { FRENCH_CATALOG } from '../../../../../infrastructure/localization/french-catalog.js';
import { ENGLISH_LIST_EXPORT_LABELS } from '../../../domain/policies/reporting/list-export-labels.policy.js';
import { CatalogTaskTexts } from './catalog-task-texts.adapter.js';

describe('CatalogTaskTexts', () => {
  const texts = new CatalogTaskTexts();

  it.each([undefined, 'en', 'de', 'fra'])(
    'serves the English copy suffix and export for %s',
    (tag) => {
      expect(texts.copySuffix(tag)).toBe(' (copy)');
      expect(texts.listExportLabels(tag)).toEqual(ENGLISH_LIST_EXPORT_LABELS);
    },
  );

  it('writes the English header row of the contract', () => {
    expect(texts.listExportLabels(undefined).headers).toEqual([
      'ID',
      'Name',
      'Status',
      'Priority',
      'Assignees',
      'Due date',
      'Labels',
    ]);
  });

  it.each(['fr', 'fr-FR', 'FR-ca'])(
    'reads the French texts of the service catalog for %s',
    (tag) => {
      expect(texts.copySuffix(tag)).toBe(FRENCH_CATALOG.copySuffix);
      expect(texts.listExportLabels(tag)).toEqual(FRENCH_CATALOG.listExport);
    },
  );

  it('translates every header, status and priority one for one', () => {
    const french = texts.listExportLabels('fr');
    expect(french.headers).toHaveLength(ENGLISH_LIST_EXPORT_LABELS.headers.length);
    expect(Object.keys(french.statuses).sort()).toEqual(
      Object.keys(ENGLISH_LIST_EXPORT_LABELS.statuses).sort(),
    );
    expect(Object.keys(french.priorities).sort()).toEqual(
      Object.keys(ENGLISH_LIST_EXPORT_LABELS.priorities).sort(),
    );
  });
});
