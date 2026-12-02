import { ImportStateError } from '../../../domain/errors/import/import-state.error.js';
import { ImportUploadError } from '../../../domain/errors/import/import-upload.error.js';
import { ImportRefusal } from '../../models/imports/import-refusal.model.js';

/**
 * Runs a request and turns the refusals of the domain into `ImportRefusal`, the one refusal type
 * the presentation maps to problems: a transition the lifecycle refuses (`import.not-ready`,
 * `import.already-started`, `import.ended`, `import.not-cancellable`,
 * `import.report-unavailable`) and a declared file that does not fit (`import.file-too-large`,
 * `import.file-type-unsupported`). Any other error passes through.
 */
export async function refusingImports<TResult>(work: () => Promise<TResult>): Promise<TResult> {
  try {
    return await work();
  } catch (error: unknown) {
    if (error instanceof ImportUploadError) throw new ImportRefusal({ reason: error.reason });
    if (error instanceof ImportStateError && error.reason !== 'invalid-state') {
      throw new ImportRefusal({ reason: error.reason, status: error.status });
    }
    throw error;
  }
}
