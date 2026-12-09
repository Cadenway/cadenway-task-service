import type { ListExportLabels } from '../../value-objects/reporting/list-export-labels.value-object.js';

/**
 * English header cells and default status and priority labels of the list CSV export, as
 * `GET /v1/lists/{listId}/tasks/export` and the `StatusKey` and `PriorityKey` schemas of
 * `components/task.yaml` give them. The French ones live in the service's French catalog.
 */
export const ENGLISH_LIST_EXPORT_LABELS: ListExportLabels = {
  headers: ['ID', 'Name', 'Status', 'Priority', 'Assignees', 'Due date', 'Labels'],
  statuses: {
    triage: 'To triage',
    backlog: 'To plan',
    todo: 'To do',
    progress: 'In progress',
    review: 'In review',
    testing: 'In testing',
    waiting: 'Waiting',
    blocked: 'Blocked',
    done: 'Done',
    cancelled: 'Cancelled',
  },
  priorities: {
    urgente: 'Urgent',
    haute: 'High',
    moyenne: 'Medium',
    basse: 'Low',
  },
};
