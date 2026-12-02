import { ImportUploadError } from '../../errors/import/import-upload.error.js';
import type { ImportSource } from '../../value-objects/import/import-source.value-object.js';

/** Bytes of an import file at most (`ImportFileSize`: 20 MiB). */
export const MAX_IMPORT_FILE_BYTES: number = 20_971_520;

/** Unused reservations a person holds at most (`409 import.upload-limit-reached`). */
export const MAX_UNUSED_UPLOADS: number = 5;

/** Milliseconds of the signed transfer of a reservation (five minutes). */
export const UPLOAD_TRANSFER_MS: number = 5 * 60_000;

/** Milliseconds after which an unused reservation lapses (one hour). */
export const UPLOAD_LAPSE_MS: number = 60 * 60_000;

/**
 * Checks a declared file against its source (`StartImportUpload` of `openapi/public/imports.yaml`):
 * 20,971,520 bytes at most (`import.file-too-large`); for `trello` the extension `.json` and the
 * media type `application/json`, for `jira` and `csv` the extension `.csv` and `text/csv`, the
 * extension compared without regard to case (`import.file-type-unsupported`).
 *
 * @returns The file name with its surrounding spaces removed.
 * @throws {ImportUploadError} With the reason of the refusal.
 */
export function checkDeclaredFile(declared: {
  readonly source: ImportSource;
  readonly fileName: string;
  readonly contentType: string;
  readonly sizeBytes: number;
}): string {
  if (declared.sizeBytes > MAX_IMPORT_FILE_BYTES) throw new ImportUploadError('file-too-large');
  const fileName = declared.fileName.trim();
  const json = declared.source === 'trello';
  const extension = json ? '.json' : '.csv';
  const mediaType = json ? 'application/json' : 'text/csv';
  if (
    fileName.length <= extension.length ||
    !fileName.toLowerCase().endsWith(extension) ||
    declared.contentType !== mediaType
  ) {
    throw new ImportUploadError('file-type-unsupported');
  }
  return fileName;
}
