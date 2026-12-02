import { describe, expect, it, vi } from 'vitest';

import { StorageImportSources } from './storage-import-source.adapter.js';

const ATELIER_NORD = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e10';
const UPLOAD = '019a7010-4b5c-7d6e-8f7a-9b0c1d2e3f50';

function storage(answer: () => Response) {
  const sign = vi.fn().mockResolvedValue('signed-token');
  const transport = vi.fn<(url: URL, init: RequestInit) => Promise<Response>>(() =>
    Promise.resolve(answer()),
  );
  return {
    sign,
    transport,
    adapter: new StorageImportSources(
      { origin: 'http://storage-service:3015', signer: { sign } },
      transport as unknown as typeof fetch,
    ),
  };
}

const problem = (status: number, code: string): Response =>
  new Response(JSON.stringify({ type: 'about:blank', title: 't', status, code }), {
    status,
    headers: { 'content-type': 'application/problem+json' },
  });

describe('StorageImportSources', () => {
  it('reads the bytes as task-service system actor of the organization', async () => {
    const { adapter, sign, transport } = storage(() => new Response('Titre\nA'));
    const content = await adapter.read(ATELIER_NORD, UPLOAD);
    expect(content.kind === 'read' ? new TextDecoder().decode(content.bytes) : null).toBe(
      'Titre\nA',
    );
    expect(sign).toHaveBeenCalledWith('storage-service', {
      organizationId: ATELIER_NORD,
      actor: { type: 'system', id: 'task-service' },
      scopes: [],
    });
    const [url, init] = transport.mock.calls[0] ?? [];
    expect(url?.toString()).toBe(
      `http://storage-service:3015/internal/v1/import-sources/${UPLOAD}/content`,
    );
    expect(init).toMatchObject({
      method: 'GET',
      headers: { authorization: 'Bearer signed-token' },
    });
  });

  it.each([
    [404, 'import-source.not-found'],
    [409, 'import-source.upload-not-ready'],
    [409, 'import-source.upload-metadata-mismatch'],
  ])('answers missing for %i %s', async (status, code) => {
    const { adapter } = storage(() => problem(status, code));
    await expect(adapter.read(ATELIER_NORD, UPLOAD)).resolves.toEqual({ kind: 'missing' });
  });

  it('throws on any other answer, so the job retries', async () => {
    const { adapter } = storage(() => problem(503, 'storage.unavailable'));
    await expect(adapter.read(ATELIER_NORD, UPLOAD)).rejects.toThrow(/503/u);
    const unconfigured = new StorageImportSources(null);
    await expect(unconfigured.read(ATELIER_NORD, UPLOAD)).rejects.toThrow(/not configured/u);
  });

  it('deletes a file, an absent one included', async () => {
    const { adapter, transport } = storage(() => new Response(null, { status: 204 }));
    await adapter.delete(ATELIER_NORD, UPLOAD);
    const [url, init] = transport.mock.calls[0] ?? [];
    expect(url?.toString()).toBe(
      `http://storage-service:3015/internal/v1/import-sources/${UPLOAD}`,
    );
    expect(init).toMatchObject({ method: 'DELETE' });
    const failing = storage(() => new Response(null, { status: 500 }));
    await expect(failing.adapter.delete(ATELIER_NORD, UPLOAD)).rejects.toThrow(/500/u);
  });
});
