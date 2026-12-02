import { describe, expect, it } from 'vitest';

import { ImportUploadError } from '../../errors/import/import-upload.error.js';
import { checkDeclaredFile, MAX_IMPORT_FILE_BYTES } from './import-upload.policy.js';

function reason(work: () => unknown): string {
  try {
    work();
  } catch (error: unknown) {
    if (error instanceof ImportUploadError) return error.reason;
    throw error;
  }
  return 'accepted';
}

describe('checkDeclaredFile: the declared file fits its source', () => {
  it('accepts a Trello JSON export and a CSV file, the extension in any case', () => {
    expect(
      checkDeclaredFile({
        source: 'trello',
        fileName: ' produit.JSON ',
        contentType: 'application/json',
        sizeBytes: 2_457_600,
      }),
    ).toBe('produit.JSON');
    expect(
      checkDeclaredFile({
        source: 'jira',
        fileName: 'Jira.csv',
        contentType: 'text/csv',
        sizeBytes: MAX_IMPORT_FILE_BYTES,
      }),
    ).toBe('Jira.csv');
  });

  it('refuses a file above 20 MiB', () => {
    expect(
      reason(() =>
        checkDeclaredFile({
          source: 'csv',
          fileName: 'a.csv',
          contentType: 'text/csv',
          sizeBytes: MAX_IMPORT_FILE_BYTES + 1,
        }),
      ),
    ).toBe('file-too-large');
  });

  it('refuses an extension or a media type that does not fit the source', () => {
    expect(
      reason(() =>
        checkDeclaredFile({
          source: 'trello',
          fileName: 'produit.csv',
          contentType: 'application/json',
          sizeBytes: 1,
        }),
      ),
    ).toBe('file-type-unsupported');
    expect(
      reason(() =>
        checkDeclaredFile({
          source: 'csv',
          fileName: 'export.csv',
          contentType: 'application/json',
          sizeBytes: 1,
        }),
      ),
    ).toBe('file-type-unsupported');
    expect(
      reason(() =>
        checkDeclaredFile({
          source: 'csv',
          fileName: '.csv',
          contentType: 'text/csv',
          sizeBytes: 1,
        }),
      ),
    ).toBe('file-type-unsupported');
  });
});
