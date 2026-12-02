import type { FactoryProvider } from '@nestjs/common';

import { IsOrganizationDeleted } from '../../../../../organization-deletion/public/deletion/is-organization-deleted.js';
import type { DeletedOrganizations } from '../../../../application/ports/outbound/organizations/deletion/deleted-organizations.port.js';
import { DELETED_ORGANIZATIONS } from '../../../tokens/organization/deleted-organizations.token.js';

/**
 * Binds `DeletedOrganizations` to the public operation `IsOrganizationDeleted` of the
 * organization-deletion module, which joins the tenant transaction of the event.
 */
export const deletedOrganizationsProvider: FactoryProvider<DeletedOrganizations> = {
  provide: DELETED_ORGANIZATIONS,
  inject: [IsOrganizationDeleted],
  useFactory: (deleted: IsOrganizationDeleted): DeletedOrganizations => ({
    isDeleted: (organizationId: string): Promise<boolean> =>
      deleted.execute({ organizationId: organizationId.toLowerCase() }),
  }),
};
