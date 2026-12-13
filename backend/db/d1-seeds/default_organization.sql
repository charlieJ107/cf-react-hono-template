-- The default organization (tenancy/membership): id and slug `default`, needed only by a deployment
-- whose admission strategy is `joinDefaultTenant`, which makes every new user a member of it (not
-- the shipped choice; see backend/src/auth/deployment.ts). Not a migration: run it once
-- after the first migration (`npm run db:seed:d1:local` / `:remote`); running it again changes nothing.
-- The Postgres counterpart is db/seeds/1792362343212_default_organization.ts.
insert into organization (id, name, slug, "createdAt")
values ('default', 'Default', 'default', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
on conflict (id) do nothing;
