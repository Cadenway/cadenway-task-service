import {
  GetOrganizationDeletionStatesInternalBody,
  GetOrganizationDeletionStatesInternalResponse,
  ListPendingOrganizationDeletionsInternalResponse,
} from '@cadenway/contracts/validators/internal/organization-service';
import type { InternalTokenSigner } from '@cadenway/nest-common';
import { assertNoActiveTransaction } from '@cadenway/nest-common/database';

import type { OrganizationDeletionStates } from '../../../application/models/recovery/organization-deletion-states.model.js';
import type { PendingOrganizationDeletionPage } from '../../../application/models/recovery/pending-organization-deletion-page.model.js';
import type { OrganizationDeletionStatesSource } from '../../../application/ports/outbound/organizations/recovery/organization-deletion-states-source.port.js';
import type { OrganizationDeletionLookup } from '../../../domain/value-objects/deletion/organization-deletion-lookup.value-object.js';
import { readBody } from './organization-deleted-organizations.adapter.js';

/**
 * Constant PAGE_LIMIT
 *
 * @description
 * Pending deletions asked per page: the maximum of `listPendingOrganizationDeletionsInternal`.
 *
 * @type {number}
 */
const PAGE_LIMIT: number = 100;

/** The origin of organization-service and task-service's own signer. */
interface Connection {
  // #region Properties
  /** Operator-supplied origin of organization-service. */
  readonly origin: string;

  /** Task's own outbound internal signer. */
  readonly signer: Pick<InternalTokenSigner, 'sign'>;
  // #endregion
}

/**
 * Class OrganizationDeletionStatesAdapter
 *
 * @description
 * `OrganizationDeletionStatesSource` on `GET /internal/v1/pending-organization-deletions`
 * (`listPendingOrganizationDeletionsInternal`) and
 * `POST /internal/v1/organization-deletion-states/lookup` (`getOrganizationDeletionStatesInternal`)
 * of organization-service, with the same internal token as the tombstone export: issuer
 * `task-service`, actor `{ type: 'system', id: 'task-service' }`, no organization and no scope.
 * Each response is validated against the contract, capped in size and mapped to the application
 * models with lower-case ids; any other answer (`404` included), a timeout or a signing failure
 * rejects without echoing upstream data.
 */
export class OrganizationDeletionStatesAdapter implements OrganizationDeletionStatesSource {
  // #region Constructor
  /** Binds the one trusted origin, the signer and the transport. */
  public constructor(
    private readonly connection: Connection | null,
    private readonly transport: typeof fetch = globalThis.fetch,
  ) {}
  // #endregion

  // #region Methods
  /** Reads one page of pending deletions after the cursor. */
  public async pendingPage(cursor: string | null): Promise<PendingOrganizationDeletionPage> {
    const page = await this.read(
      (origin: string) => {
        const url = new URL('/internal/v1/pending-organization-deletions', origin);
        url.searchParams.set('limit', String(PAGE_LIMIT));
        if (cursor !== null) url.searchParams.set('cursor', cursor);
        return url;
      },
      undefined,
      (value: unknown) => ListPendingOrganizationDeletionsInternalResponse.parse(value),
    );
    return {
      items: page.items.map((item) => ({
        organizationId: item.organizationId.toLowerCase(),
        deletionSequence: item.deletionSequence,
        deleteAt: new Date(item.deleteAt),
      })),
      nextCursor: page.nextCursor,
    };
  }

  /** Reads the current deletion state of the organizations. */
  public async lookup(organizationIds: readonly string[]): Promise<OrganizationDeletionStates> {
    const body = GetOrganizationDeletionStatesInternalBody.parse({
      organizationIds: [...organizationIds],
    });
    const states = await this.read(
      (origin: string) => new URL('/internal/v1/organization-deletion-states/lookup', origin),
      body,
      (value: unknown) => GetOrganizationDeletionStatesInternalResponse.parse(value),
    );
    return {
      items: states.items.map((item) => {
        const organizationId: string = item.organizationId.toLowerCase();
        let lookup: OrganizationDeletionLookup;
        switch (item.status) {
          case 'active':
            lookup = { status: item.status, deletionSequence: item.deletionSequence };
            break;
          case 'pending-deletion':
            lookup = {
              status: item.status,
              deletionSequence: item.deletionSequence,
              deleteAt: new Date(item.pendingDeletion.deleteAt),
            };
            break;
          case 'deleted':
            lookup = { status: item.status, deletionSequence: item.deletionSequence };
            break;
        }
        return { ...lookup, organizationId };
      }),
      unknown: states.unknown.map((id: string) => id.toLowerCase()),
    };
  }

  /**
   * Sends one signed request, `GET` without a body and `POST` with one, and parses a `200` JSON
   * answer; rejects on anything else without upstream data.
   */
  private async read<T>(
    target: (origin: string) => URL,
    body: object | undefined,
    parse: (value: unknown) => T,
  ): Promise<T> {
    assertNoActiveTransaction();
    if (this.connection === null) {
      throw new Error('The organization deletion states source is not configured.');
    }
    const { origin, signer } = this.connection;
    try {
      const token = await signer.sign('organization-service', {
        organizationId: null,
        actor: { type: 'system', id: 'task-service' },
        scopes: [],
      });
      const response = await this.transport(target(origin), {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          accept: 'application/json',
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(5_000),
        redirect: 'error',
        cache: 'no-store',
      });
      const mediaType = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
      if (response.status === 200 && mediaType === 'application/json') {
        return parse(await readBody(response));
      }
      void response.body?.cancel().catch(() => undefined);
    } catch {
      // Upstream and signing errors can contain credential or response data.
    }
    throw new Error('The organization deletion states source is unavailable.');
  }
  // #endregion
}
