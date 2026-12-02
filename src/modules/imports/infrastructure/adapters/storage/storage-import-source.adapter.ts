import type { InternalTokenSigner } from '@cadenway/nest-common';
import { assertNoActiveTransaction } from '@cadenway/nest-common/database';

import type { ImportSourceContent } from '../../../application/models/imports/import-source-content.model.js';
import type { ImportSourceStorage } from '../../../application/ports/outbound/storage/imports/import-source-storage.port.js';

/** Bytes of an import file at most (`ImportFileSize`), which a read never exceeds. */
const MAX_FILE_BYTES: number = 20_971_520;

/** Milliseconds a read of a 20 MiB file may take, the body included. */
const READ_TIMEOUT_MS: number = 60_000;

/** Milliseconds a deletion may take. */
const DELETE_TIMEOUT_MS: number = 5_000;

/** The origin of storage-service and task-service's own signer. */
interface Connection {
  // #region Properties
  /** Operator-supplied origin of storage-service. */
  readonly origin: string;

  /** Task's own outbound internal signer. */
  readonly signer: Pick<InternalTokenSigner, 'sign'>;
  // #endregion
}

/** The problem codes of `readImportSourceInternal` that mean the import's file is not there. */
const MISSING_CODES: ReadonlySet<string> = new Set([
  'import-source.not-found',
  'import-source.upload-not-ready',
  'import-source.upload-metadata-mismatch',
]);

/**
 * Class StorageImportSources
 *
 * @description
 * `ImportSourceStorage` on the import sources of storage-service
 * (`openapi/internal/storage-service.yaml`): `GET /internal/v1/import-sources/{uploadId}/content`
 * (`readImportSourceInternal`) and `DELETE /internal/v1/import-sources/{uploadId}`
 * (`deleteImportSourceInternal`), each with an internal token of the issuer `task-service`, the
 * actor `{ type: 'system', id: 'task-service' }` and the organization of the import, as both
 * operations require. A read answers the bytes, capped at 20 MiB; `404` and the two `409` of a
 * source never transferred or no longer matching its declaration answer `missing` (`file-missing`);
 * a deletion answers `204` for an absent source too. Any other answer, a timeout or a signing
 * failure throws without echoing upstream data, and the job retries. Never called inside a
 * transaction.
 */
export class StorageImportSources implements ImportSourceStorage {
  // #region Constructor
  /** Binds the one trusted origin, the signer and the transport. */
  public constructor(
    private readonly connection: Connection | null,
    private readonly transport: typeof fetch = globalThis.fetch,
  ) {}
  // #endregion

  // #region Methods
  /** Reads the bytes of the file. */
  public async read(
    organizationId: string,
    uploadId: string,
    signal?: AbortSignal,
  ): Promise<ImportSourceContent> {
    const response = await this.call(
      organizationId,
      uploadId,
      'content',
      'GET',
      READ_TIMEOUT_MS,
      signal,
    );
    if (response.status === 200) return { kind: 'read', bytes: await readBytes(response) };
    const code = await problemCode(response);
    if (
      response.status === 404 ||
      (response.status === 409 && code !== null && MISSING_CODES.has(code))
    ) {
      return { kind: 'missing' };
    }
    throw new Error(`Storage answered ${String(response.status)} to the read of an import source.`);
  }

  /** Deletes the file. */
  public async delete(organizationId: string, uploadId: string): Promise<void> {
    const response = await this.call(organizationId, uploadId, '', 'DELETE', DELETE_TIMEOUT_MS);
    void response.body?.cancel().catch(() => undefined);
    if (response.status !== 204 && response.status !== 404) {
      throw new Error(
        `Storage answered ${String(response.status)} to the deletion of an import source.`,
      );
    }
  }

  /** Signs and sends one call. */
  private async call(
    organizationId: string,
    uploadId: string,
    suffix: string,
    method: 'GET' | 'DELETE',
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<Response> {
    assertNoActiveTransaction();
    if (this.connection === null) throw new Error('The storage-service origin is not configured.');
    const { origin, signer } = this.connection;
    try {
      const token = await signer.sign('storage-service', {
        organizationId,
        actor: { type: 'system', id: 'task-service' },
        scopes: [],
      });
      const path = `/internal/v1/import-sources/${encodeURIComponent(uploadId)}${suffix === '' ? '' : `/${suffix}`}`;
      return await this.transport(new URL(path, origin), {
        method,
        headers: { authorization: `Bearer ${token}`, accept: '*/*' },
        signal:
          signal === undefined
            ? AbortSignal.timeout(timeoutMs)
            : AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
        redirect: 'error',
        cache: 'no-store',
      });
    } catch {
      // Upstream and signing errors can contain credential or response data.
      throw new Error('storage-service is unreachable.');
    }
  }
  // #endregion
}

/** Reads a body of 20 MiB at most. */
async function readBytes(response: Response): Promise<Uint8Array> {
  const reader = response.body?.getReader();
  if (reader === undefined) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const result = await reader.read();
      if (result.done) return Buffer.concat(chunks, length);
      length += result.value.byteLength;
      if (length > MAX_FILE_BYTES) throw new Error('The import source is larger than 20 MiB.');
      chunks.push(result.value);
    }
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

/** The `code` of a problem answer, or `null`. */
async function problemCode(response: Response): Promise<string | null> {
  try {
    const body: unknown = await response.json();
    return typeof body === 'object' &&
      body !== null &&
      'code' in body &&
      typeof body.code === 'string'
      ? body.code
      : null;
  } catch {
    return null;
  }
}
