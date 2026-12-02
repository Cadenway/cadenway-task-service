/** The unit of work of the imports module. */
export const IMPORTS_UNIT_OF_WORK: unique symbol = Symbol('ImportsUnitOfWork');

/** The membership copy as the imports module reads it. */
export const IMPORT_MEMBERS: unique symbol = Symbol('ImportMembers');

/** The target spaces as the imports module reads them. */
export const IMPORT_SPACES: unique symbol = Symbol('ImportSpaces');

/** The list, task and comment writes of a run. */
export const IMPORT_WRITER: unique symbol = Symbol('ImportWriter');

/** The import sources of storage-service. */
export const IMPORT_SOURCE_STORAGE: unique symbol = Symbol('ImportSourceStorage');

/** The system unit of work of the reconciliation. */
export const IMPORTS_SYSTEM_UNIT_OF_WORK: unique symbol = Symbol('ImportsSystemUnitOfWork');
