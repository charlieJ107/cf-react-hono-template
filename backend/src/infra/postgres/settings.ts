import { sql, type ColumnType, type Kysely } from "kysely";
import type { Owner } from "../../tenancy/owner.js";
import type { NamespaceChange, SettingsRepository, SettingsScope, StoredOverrides } from "../../modules/settings/index.js";

type Time = ColumnType<Date, string | undefined, string>;

/** Kysely view of `settings` (migration 1792362343220_settings). */
export interface SettingsTables {
  settings: {
    scope: SettingsScope;
    tenant_id: string;
    subject_id: string;
    namespace: string;
    /** jsonb: read as parsed JSON, written as a serialized `::jsonb` expression. */
    value: ColumnType<Record<string, unknown>, unknown, unknown>;
    created_at: Time;
    updated_at: Time;
    deleted_at: ColumnType<Date | null, string | null | undefined, string | null>;
  };
}

/**
 * The Postgres storage of the settings module; the only writer of `settings`. Unqualified table
 * name: the connection's search_path selects the schema.
 *
 * A namespace's change is one upsert (design D4): the row lock serialises two patches of one row,
 * and each merges into what the other committed, so concurrent patches of different members both
 * take effect with no read-modify-write here. A soft-deleted row is revived empty, so values it held
 * before its deletion do not return. Several namespaces run in one transaction, and the result is
 * read back in it.
 */
export function createPostgresSettings(db: Kysely<SettingsTables>): SettingsRepository {
  const read = async (executor: Kysely<SettingsTables>, scope: SettingsScope, owner: Owner): Promise<StoredOverrides> => {
    const rows = await executor.selectFrom("settings").select(["namespace", "value"])
      .where("scope", "=", scope).where("tenant_id", "=", owner.tenantId).where("subject_id", "=", owner.ownerId).where("deleted_at", "is", null).execute();
    return Object.fromEntries(rows.map((row) => [row.namespace, row.value]));
  };
  const apply = (executor: Kysely<SettingsTables>, scope: SettingsScope, owner: Owner, { namespace, set, reset }: NamespaceChange) =>
    sql`insert into settings (scope, tenant_id, subject_id, namespace, value) values (${scope}, ${owner.tenantId}, ${owner.ownerId}, ${namespace}, ${JSON.stringify(set)}::jsonb)
      on conflict (scope, tenant_id, subject_id, namespace) do update
      set value = (case when settings.deleted_at is null then settings.value else '{}'::jsonb end || excluded.value) - ${reset}::text[],
        updated_at = current_timestamp, deleted_at = null`.execute(executor);
  return {
    read: (scope, owner) => read(db, scope, owner),
    patch: (scope, owner, changes) => db.transaction().execute(async (tx) => {
      for (const change of changes) await apply(tx, scope, owner, change);
      return read(tx, scope, owner);
    }),
  };
}
