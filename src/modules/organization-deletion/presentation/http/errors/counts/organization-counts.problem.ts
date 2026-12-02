import { ProblemException } from '@cadenway/nest-common';

import { OrganizationCountsRefusal } from '../../../../application/models/counts/organization-counts-refusal.model.js';

/** Maps the refusals of the counts to the problem codes of `getOrganizationCountsInternal`. */
export async function answerOrganizationCounts<TResult>(
  work: () => Promise<TResult>,
): Promise<TResult> {
  try {
    return await work();
  } catch (error: unknown) {
    if (!(error instanceof OrganizationCountsRefusal)) throw error;
    switch (error.reason) {
      case 'organization-not-found':
        throw new ProblemException({ status: 404, code: 'organization.not-found' });
      case 'role-forbidden':
        throw new ProblemException({ status: 403, code: 'organization.role-forbidden' });
    }
  }
}
