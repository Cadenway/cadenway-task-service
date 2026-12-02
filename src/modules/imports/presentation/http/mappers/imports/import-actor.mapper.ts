import { getOrganizationContext, ProblemException } from '@cadenway/nest-common';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

/**
 * The verified organization and person of the internal token, lower-cased; never from the body.
 *
 * @throws {ProblemException} `403 auth.actor-not-allowed` or `auth.organization-required`.
 */
export function importActor(): { readonly organizationId: string; readonly actorUserId: string } {
  const context = getOrganizationContext();
  if (context?.actor.type !== 'user' || context.actor.id === null || !UUID.test(context.actor.id)) {
    throw new ProblemException({ status: 403, code: 'auth.actor-not-allowed' });
  }
  if (context.organizationId === null) {
    throw new ProblemException({ status: 403, code: 'auth.organization-required' });
  }
  return {
    organizationId: context.organizationId.toLowerCase(),
    actorUserId: context.actor.id.toLowerCase(),
  };
}
