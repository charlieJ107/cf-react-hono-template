import { type Kysely, sql } from 'kysely'

// The settings module's overrides (settings/store "Stored
// overrides belong to a scope"). One row per (scope, tenant, subject, namespace) holding only the members
// the subject changed; defaults live in code. modules/settings through infra/postgres/settings.ts is
// the only writer. Frozen once published.
const statements = [
	`create table settings (
		-- Only 'user' exists; platform and tenant are a change of this CHECK and of the resolver.
		scope text not null check (scope in ('user')),
		-- The tenant the subject acts in (tenancy/owner): an organization id, or 'personal:' and the
		-- user id for the subject's personal space; the same user has separate overrides in each
		-- tenant. No foreign key: a personal space has no row. The CHECK below keeps a personal
		-- tenant to its own user.
		tenant_id text not null,
		-- The user id for scope 'user'. No foreign key: a platform row would have no subject; users
		-- are soft-deleted, so user rows are never orphaned.
		subject_id text not null,
		namespace text not null,
		-- Overridden members only; {} after every member was reset. Not checked here: a value that no
		-- longer fits its member resolves to the default when read.
		value jsonb not null,
		created_at timestamptz not null default current_timestamp,
		updated_at timestamptz not null default current_timestamp,
		deleted_at timestamptz,
		primary key (scope, tenant_id, subject_id, namespace),
		check (substr(tenant_id, 1, 9) <> 'personal:' or tenant_id = 'personal:' || subject_id)
	)`,
]

// `any` is required here since migrations should be frozen in time. alternatively, keep a "snapshot" db interface.
export async function up(db: Kysely<any>): Promise<void> {
	for (const statement of statements) await sql.raw(statement).execute(db)
}

// `any` is required here since migrations should be frozen in time. alternatively, keep a "snapshot" db interface.
export async function down(db: Kysely<any>): Promise<void> {
	await db.schema.dropTable('settings').ifExists().execute()
}
