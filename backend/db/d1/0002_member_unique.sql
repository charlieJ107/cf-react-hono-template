-- tenancy/membership: a user is a member of an organization at most once. The organization plugin
-- checks for an existing member in code; this index makes that hold under concurrency and is the
-- conflict target of the admission insert (tenancy/store.ts). On Postgres it is part of the auth
-- baseline migration.
create unique index member_organization_user on member ("organizationId", "userId");
