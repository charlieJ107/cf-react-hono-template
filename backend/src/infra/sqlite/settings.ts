import { sql, type Kysely } from "kysely";
import type { Owner } from "../../tenancy/owner.js";
import type { NamespaceChange, SettingsRepository, SettingsScope, StoredOverrides } from "../../modules/settings/index.js";

/** How often one namespace's change is retried when another writer changed the row in between. */
const ATTEMPTS = 8;

type Row = { namespace: string; value: string; deleted_at: string | null };

/**
 * The SQLite storage of the settings module (Cloudflare D1, and any SQLite reached through Kysely);
 * the only writer of `settings` there. `value` is JSON text.
 *
 * Weaker than the Postgres storage (infra/postgres/settings.ts), because D1 has neither interactive
 * transactions nor row locks:
 * - A namespace's change is optimistic: read the row, merge in code, write it back only if the
 *   stored text is still what was read, and try again otherwise. Two concurrent patches of
 *   different members of one namespace both take effect, as on Postgres; after ATTEMPTS lost races
 *   the patch fails with an error instead of overwriting.
 * - Several namespaces of one patch are written one after another, not in one transaction: a
 *   failure in between leaves the earlier namespaces changed.
 * A soft-deleted row is revived empty, so values it held before its deletion do not return.
 */
export function createSqliteSettings(db: Kysely<any>): SettingsRepository {
  const rowsOf = async (scope: SettingsScope, owner: Owner, namespace?: string) => {
    const { rows } = await sql<Row>`select namespace, value, deleted_at from settings
      where scope = ${scope} and tenant_id = ${owner.tenantId} and subject_id = ${owner.ownerId}
      ${namespace === undefined ? sql`` : sql`and namespace = ${namespace}`}`.execute(db);
    return rows;
  };
  const read = async (scope: SettingsScope, owner: Owner): Promise<StoredOverrides> =>
    Object.fromEntries((await rowsOf(scope, owner)).filter((row) => row.deleted_at === null)
      .map((row) => [row.namespace, JSON.parse(row.value) as Record<string, unknown>]));
  const apply = async (scope: SettingsScope, owner: Owner, { namespace, set, reset }: NamespaceChange) => {
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const [row] = await rowsOf(scope, owner, namespace);
      const next: Record<string, unknown> = { ...(row && row.deleted_at === null ? JSON.parse(row.value) as Record<string, unknown> : {}), ...set };
      for (const member of reset) delete next[member];
      const value = JSON.stringify(next);
      const now = new Date().toISOString();
      const written = row
        ? await sql`update settings set value = ${value}, updated_at = ${now}, deleted_at = null
            where scope = ${scope} and tenant_id = ${owner.tenantId} and subject_id = ${owner.ownerId} and namespace = ${namespace}
              and value = ${row.value} and deleted_at is ${row.deleted_at}`.execute(db)
        : await sql`insert into settings (scope, tenant_id, subject_id, namespace, value, created_at, updated_at)
            values (${scope}, ${owner.tenantId}, ${owner.ownerId}, ${namespace}, ${value}, ${now}, ${now})
            on conflict (scope, tenant_id, subject_id, namespace) do nothing`.execute(db);
      if (Number(written.numAffectedRows ?? 0) > 0) return;
    }
    throw new Error(`The settings namespace "${namespace}" kept changing; the patch was not applied.`);
  };
  return {
    read,
    async patch(scope, owner, changes) {
      for (const change of changes) await apply(scope, owner, change);
      return read(scope, owner);
    },
  };
}
