import type { PoolClient } from 'pg';

/** An index the migrator builds concurrently, outside the transaction of every migration. */
interface ConcurrentIndex {
  // #region Properties
  /** Name of the index in the `public` schema, as the Drizzle schema declares it. */
  readonly name: string;

  /** What follows `create index concurrently <name>`. */
  readonly definition: string;
  // #endregion
}

/**
 * Constant concurrentIndexes
 *
 * @description
 * The indexes a migration declares (in the Drizzle schema and its snapshot) but leaves out of its
 * SQL, so that building them never blocks the writes of the running version: the partial index of
 * the open intake stops the reconciliation of the recovery of missed deletions confirms (migration
 * 0028).
 *
 * @type {readonly ConcurrentIndex[]}
 */
const concurrentIndexes: readonly ConcurrentIndex[] = [
  {
    name: 'organization_deletions_open_stop_index',
    definition: `on public.organization_deletions using btree (organization_id)
      where intake_stopped and deleted_at is null and not final_deletion_observed`,
  },
];

/**
 * Builds the indexes of `concurrentIndexes` concurrently, outside any transaction, after the
 * migrations, under the migration lock the caller holds. An index a failed earlier build left
 * invalid is dropped concurrently and built again; a valid one is left as it is, so the step runs
 * at every start of the migrator.
 *
 * @param client - The migrator's session, outside any transaction.
 */
export async function finishConcurrentIndexes(client: Pick<PoolClient, 'query'>): Promise<void> {
  for (const index of concurrentIndexes) {
    const found = await client.query<{ readonly valid: boolean }>(
      `select i.indisvalid as valid from pg_index i
         join pg_class c on c.oid = i.indexrelid
        where c.relnamespace = 'public'::regnamespace and c.relname = $1`,
      [index.name],
    );
    const valid: boolean | undefined = found.rows[0]?.valid;
    if (valid === true) continue;
    if (valid === false) await client.query(`drop index concurrently public.${index.name}`);
    await client.query(`create index concurrently ${index.name} ${index.definition}`);
  }
}
