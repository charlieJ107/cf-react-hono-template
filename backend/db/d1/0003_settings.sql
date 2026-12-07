-- The settings module's overrides (settings/store): one row per (scope, tenant, subject, namespace)
-- holding only the members the subject changed, as JSON text; defaults live in code.
-- The Postgres counterpart is db/migrations/1792362343220_settings.ts. Frozen once published.
create table settings (
	scope text not null check (scope in ('user')),
	tenant_id text not null references organization (id) on delete restrict,
	subject_id text not null,
	namespace text not null,
	value text not null,
	created_at text not null,
	updated_at text not null,
	deleted_at text,
	primary key (scope, tenant_id, subject_id, namespace)
);
