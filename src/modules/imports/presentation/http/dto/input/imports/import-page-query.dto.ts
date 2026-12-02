import { ListImportsInternalQueryParams } from '@cadenway/contracts/validators/internal/task-service';
import { zodDto } from '@cadenway/nest-common';

/** The cursor and page size of the list of imports; any other parameter is refused. */
export class ImportPageQuery extends zodDto(ListImportsInternalQueryParams.strict()) {}
