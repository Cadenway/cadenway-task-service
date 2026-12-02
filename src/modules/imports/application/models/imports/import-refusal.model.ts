import type { MappingIssue } from '../../../domain/value-objects/import/mapping-issue.value-object.js';

/** Why the application refuses an import request, with the details its problem carries. */
type Refusal =
  | { readonly reason: 'organization-not-found' }
  | { readonly reason: 'role-forbidden' }
  | { readonly reason: 'space-not-found' }
  | { readonly reason: 'role-insufficient'; readonly role: 'edit' | 'comment' | 'view' | null }
  | { readonly reason: 'upload-not-found' }
  | { readonly reason: 'upload-used' }
  | { readonly reason: 'upload-limit-reached' }
  | { readonly reason: 'already-active'; readonly importId: string }
  | { readonly reason: 'import-not-found' }
  | { readonly reason: 'version-mismatch'; readonly version: number }
  | { readonly reason: 'mapping-invalid'; readonly issues: readonly MappingIssue[] }
  | { readonly reason: 'member-invalid'; readonly userIds: readonly string[] }
  | {
      readonly reason: 'status-hidden';
      readonly statuses: readonly string[];
      readonly values: readonly string[];
    }
  | { readonly reason: 'file-too-large' }
  | { readonly reason: 'file-type-unsupported' }
  | {
      readonly reason:
        'not-ready' | 'already-started' | 'ended' | 'not-cancellable' | 'report-unavailable';
      readonly status: string;
    };

/**
 * A refusal of an import request (`openapi/public/imports.yaml`), which the presentation maps to
 * the published problem: `organization.*`, `space.not-found`, `access.role-insufficient`,
 * `import.*` or `request.version-mismatch`.
 */
export class ImportRefusal extends Error {
  // #region Constructor
  /** Names the refusal and its details. */
  public constructor(public readonly refusal: Refusal) {
    super(`The import request was refused (${refusal.reason}).`);
    this.name = 'ImportRefusal';
  }
  // #endregion
}
