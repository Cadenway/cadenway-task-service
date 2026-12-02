import type { ImportFailureCode } from './import-failure-code.value-object.js';
import type { SourceDocument } from './source-document.value-object.js';

/**
 * What reading a file gives: the document, or the failure of the import (`file-unreadable`,
 * `format-unrecognized` and the three limits of `ImportFailureCode`).
 */
export type SourceReading =
  | { readonly kind: 'read'; readonly document: SourceDocument }
  | { readonly kind: 'failed'; readonly failure: ImportFailureCode };
