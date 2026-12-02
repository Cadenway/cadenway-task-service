# Imports

## Purpose

Brings the work of Trello, Jira and CSV exports into a space (`openapi/public/imports.yaml`):
reads the uploaded file, analyzes it, maps its statuses and people, and plans every list, task,
subtask, checklist item, label and comment within the bounds of a task, with one report row per
source item. The upload itself and the stored file belong to cadenway-storage-service; tasks,
lists and comments are written by their owning modules.

## Public entry points

None.

## Owned tables

| Table                | Key                                      | Organization scoping                                     |
| -------------------- | ---------------------------------------- | -------------------------------------------------------- |
| `import_uploads`     | `(organization_id, id)`                  | `organization_id`, policy of the kit, enabled and forced |
| `imports`            | `(organization_id, id)`                  | `organization_id`, policy of the kit, enabled and forced |
| `import_report_rows` | `(organization_id, import_id, position)` | `organization_id`, policy of the kit, enabled and forced |

`migrations/0029_onboarding_imports.sql` creates them. `imports_active_index` keeps one import per
person outside the terminal states and `imports_upload_index` one import per reservation. The
report rows go with their import. The erasure of a deleted organization empties the three tables.

## API

None yet.

## Events emitted

None.

## Events consumed

None.

## Invariants

- Parsing and planning are pure: the same bytes, options, analysis, mapping and write context give
  the same plan.
- A planned task never exceeds the limits of a task: 300-character name, 50,000-character
  description, 20 labels of 32 characters, 20 assignees, 100 checklist items of 300 characters,
  5,000-character comments, three levels and 25 direct subtasks. Each adjustment is reported.
- The report encodes every `sourceRef` cell as the contract's spreadsheet-safe cell encoding says.

## Transactions

None yet.

## Decisions

- The lifecycle deadlines are settled on read and write (`Import.settle`): an analysis or a run
  older than 10 minutes fails with `timed-out`, a `ready` import expires 24 hours after its first
  analysis.
