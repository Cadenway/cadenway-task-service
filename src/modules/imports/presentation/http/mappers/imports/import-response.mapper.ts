import type {
  Import,
  ImportPage,
  ImportUploadReservation,
} from '@cadenway/contracts/types/internal/task-service';
import { decodeCursor, encodeCursor, ProblemException } from '@cadenway/nest-common';

import type { ImportPagePosition } from '../../../../application/models/imports/import-page-position.model.js';
import type { ImportPage as ImportPageView } from '../../../../application/projections/imports/import-page.projection.js';
import type { ImportUploadView } from '../../../../application/projections/imports/import-upload-view.projection.js';
import type { ImportView } from '../../../../application/projections/imports/import-view.projection.js';

/** The list a cursor continues: the person, the organization and the order. */
function listOf(organizationId: string, actorUserId: string): unknown {
  return { organizationId, actorUserId, order: 'createdAt-desc,id-desc' };
}

/** An import as `Import` of the contract. */
export function importResponse(view: ImportView): Import {
  return {
    id: view.id,
    source: view.source,
    fileName: view.fileName,
    sizeBytes: view.sizeBytes,
    spaceId: view.spaceId,
    status: view.status,
    analysis:
      view.analysis === null
        ? null
        : {
            ...view.analysis,
            lists: view.analysis.lists.map((list) => ({ ...list })),
            statuses: view.analysis.statuses.map((status) => ({ ...status })),
            members: view.analysis.members.map((member) => ({ ...member })),
            columns: view.analysis.columns.map((column) => ({
              ...column,
              samples: [...column.samples],
            })),
          },
    mapping:
      view.mapping === null
        ? null
        : {
            statusMapping: view.mapping.statusMapping.map((entry) => ({ ...entry })),
            memberMapping: view.mapping.memberMapping.map((entry) => ({ ...entry })),
          },
    progress: view.progress === null ? null : { ...view.progress },
    result:
      view.result === null
        ? null
        : {
            ...view.result,
            lists: view.result.lists.map((list) => ({ ...list })),
            issues: view.result.issues.flatMap((issue) =>
              issue.code === null ? [] : [{ ...issue, code: issue.code }],
            ),
          },
    failure: view.failure === null ? null : { ...view.failure },
    createdAt: view.createdAt.toISOString(),
    updatedAt: view.updatedAt.toISOString(),
    expiresAt: view.expiresAt.toISOString(),
    version: view.version,
  };
}

/** A reservation as `ImportUploadReservation` of the contract. */
export function uploadResponse(view: ImportUploadView): ImportUploadReservation {
  return { ...view, expiresAt: view.expiresAt.toISOString() };
}

/** A page with the opaque cursor of its next page, bound to the person and the organization. */
export function pageResponse(
  page: ImportPageView,
  organizationId: string,
  actorUserId: string,
): ImportPage {
  return {
    items: page.items.map(importResponse),
    nextCursor:
      page.next === null
        ? null
        : encodeCursor(
            { sort: [page.next.createdAt.toISOString()], id: page.next.id },
            listOf(organizationId, actorUserId),
          ),
  };
}

/**
 * The position a cursor continues from.
 *
 * @throws {ProblemException} `400 request.invalid` for a cursor malformed or of another list.
 */
export function pagePosition(
  cursor: string | undefined,
  organizationId: string,
  actorUserId: string,
): ImportPagePosition | null {
  if (cursor === undefined) return null;
  const position = decodeCursor(cursor, listOf(organizationId, actorUserId));
  const [createdAt] = position.sort;
  const instant = typeof createdAt === 'string' ? new Date(createdAt) : new Date(Number.NaN);
  if (position.sort.length !== 1 || Number.isNaN(instant.getTime())) {
    throw new ProblemException({
      status: 400,
      code: 'request.invalid',
      details: {
        issues: [
          { in: 'query', path: 'cursor', code: 'invalid_cursor', message: 'Unknown cursor.' },
        ],
      },
    });
  }
  return { createdAt: instant, id: position.id };
}
