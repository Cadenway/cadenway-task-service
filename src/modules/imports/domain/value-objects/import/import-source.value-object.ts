/**
 * Tool a file comes from (`ImportSource` of `openapi/public/imports.yaml`, "Outil d’origine"):
 * a Trello board JSON export, a Jira CSV export, or any CSV file with a header row.
 */
export type ImportSource = 'trello' | 'jira' | 'csv';

/** The sources an import accepts, in the order of the wizard. */
export const IMPORT_SOURCES: readonly ImportSource[] = Object.freeze(['trello', 'jira', 'csv']);
