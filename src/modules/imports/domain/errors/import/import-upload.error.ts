import { DomainError } from './domain.error.js';

/**
 * A declared file the upload reservation refuses (`StartImportUpload` of
 * `openapi/public/imports.yaml`): above 20 MiB, or an extension or media type that does not fit
 * the source.
 */
export class ImportUploadError extends DomainError {
  // #region Constructor
  /** Names the published refusal. */
  public constructor(public readonly reason: 'file-too-large' | 'file-type-unsupported') {
    super(`The import upload was refused (${reason}).`);
  }
  // #endregion
}
