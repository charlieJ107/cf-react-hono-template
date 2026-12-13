-- The settings module's overrides (settings/store): one row per (scope, tenant, subject, namespace)
-- holding only the members the subject changed, as JSON text; defaults live in code.
-- The Postgres counterpart is db/migrations/1792362343220_settings.ts. Frozen once published.
create table settings (
	scope text not null check (scope in ('user')),
	-- An organization id, or 'personal:' and the user id (tenancy/owner); no foreign key, since a
	-- personal space has no row.
	tenant_id text not null,
	subject_id text not null,
	namespace text not null,
	value text not null,
	created_at text not null,
	updated_at text not null,
	deleted_at text,
	primary key (scope, tenant_id, subject_id, namespace),
	check (substr(tenant_id, 1, 9) <> 'personal:' or tenant_id = 'personal:' || subject_id)
);
