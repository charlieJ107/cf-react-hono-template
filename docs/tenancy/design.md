# Design — `tenancy` module

> Durable module design; serves [requirements](requirements.md).

## 1. Files

| File | What it holds |
|---|---|
| `backend/src/tenancy/owner.ts` | `Owner = { tenantId, ownerId }` and `sameOwner`. No imports. |
| `backend/src/tenancy/store.ts` | The ports `Memberships` (`tenantsOf(userId)`), `MemberListing` (`members()`), `TenancyStore` (both, plus what admission writes), and `createTenancyStore(db, dbType)`, the Kysely implementation over the authentication library's `organization` and `member` tables, for Postgres and SQLite (Cloudflare D1). |
| `backend/src/tenancy/admission.ts` | `TenantAdmission`, the strategies `joinDefaultTenant`, `personalTenant`, `noAdmission`, and `admitAndChooseTenant`, the body of the session hook. |
| `backend/src/auth/deployment.ts` | The deployment's choices: `allowUserToCreateOrganization`, the admission strategy and the switched-off endpoints. |
| `backend/src/auth/options.ts` | The `organization` plugin and the `session.create.before` hook. |
| `backend/src/http/require-auth.ts` | `chooseTenant` and the owner resolution of `requireAuth`. |
| `backend/db/seeds/1792362343212_default_organization.ts`, `backend/db/d1-seeds/default_organization.sql` | The default organization, for Postgres and for D1. |

The store is in the core layer, not in `infra/`: the auth options are core code shared
with the authentication CLI and build the session hook from the `db` they are given, so they cannot
import `infra/`. It uses only Kysely, no driver. Each runtime passes a store over its own database
to `createApp` as `AppDeps.memberships`.

One implementation serves both databases. Every write is a single idempotent statement, so
neither needs a transaction and the guarantees are the same on Postgres and on D1, which has no
interactive transactions. The one difference is the time of a new row: `now()` on Postgres, an
ISO 8601 text written by the code on SQLite, as the authentication library stores dates there.

## 2. The owner

`Owner = { tenantId: string; ownerId: string }` stands at every module boundary where a bare
`ownerId: string` would otherwise be passed. Row types keep `ownerId` and carry `tenantId` beside
it. Reference types that embed an owner stay flat: `{ tenantId, ownerId, key }`, built with
`{ ...owner, key }`. Two positional strings would compile when swapped; one object does not.

The field is `ownerId`, not `userId`: it names the role the user has for the row. A log record
that carries `ownerId` carries `tenantId` beside it.

## 3. Keys

Each owned table has `tenant_id text not null references organization (id) on delete restrict`
directly before its owner column. Every primary key, unique constraint, composite foreign key and
index that contains the owner column has `tenant_id` in front of it. The one owned table of the
template is `settings`, with `primary key (scope, tenant_id, subject_id, namespace)`. A table a
project adds follows the same rule, for example `unique (tenant_id, owner_id, id)` on a parent
and `(tenant_id, owner_id, parent_id) → parent (tenant_id, owner_id, id)` on its child. Both
migration sets (Postgres and D1) carry the same columns and keys.

- Tables whose primary key is a global id alone keep it; they gain the column, the foreign key and,
  where they reference an owned row, a composite foreign key carrying the tenant.
- `tenant_id` leads the indexes. With equality on both columns the order costs nothing for the
  per-owner reads, and an index that starts with it serves "everything of a tenant".
- Where a table's owner column is nullable, its `tenant_id` is nullable with it.
- No tenant column: platform-wide tables and the authentication library's tables.

`backend/test/tenancy-postgres.ts` (run on demand) runs the whole Postgres migration timeline in a
schema of its own and checks every table against this rule: which tables have the column, its
nullability and foreign key, and that every unique key and composite foreign key containing the
owner column has `tenant_id` before it. It fails on a table it does not know, so a new table is
added to its lists. The D1 migrations have no such check; they are kept equal by review.

## 4. Isolation

Every repository statement filters on the tenant and the owner. There is no row-level security: a
pooled Postgres connection (transaction mode) cannot hold a session variable, D1 has none, and the
module boundary already forces an `Owner` into every call. Each repository contract suite has a
case with the **same user id in another tenant**, run in CI against the in-memory and the SQLite
implementation and on Postgres by the module's on-demand script; a statement that filters by user
alone fails it. The in-memory fakes implement the same rule, so route tests exercise it too.

Work that reads across all owners on purpose (a sweep a project adds) stays global; the rows it
returns carry the tenant.

## 5. Resolving a request's owner

`requireAuth(auth)` takes `{ api, memberships }`. After `getSession` it reads the user's
memberships (`tenantsOf`: ordered by membership creation) and `chooseTenant` picks the session's
`activeOrganizationId` if it is among them, else the only one, else nothing (403 `NO_TENANT`). It
sets `c.var.owner`; `c.var.session` is unchanged. The membership is read on every request,
although the session cookie is cached for five minutes, because the library clears
`activeOrganizationId` only on the session that removed a member.

`requireAdmin` resolves no owner: administrator routes act on platform-wide data. A route behind
it that needs owners reads them from `MemberListing.members()` or from its path.

## 6. Organizations and admission

The `organization` plugin runs with `disableOrganizationDeletion: true` and a membership limit of
`Number.MAX_SAFE_INTEGER` (the plugin reads `membershipLimit || 100`, so 0 or `Infinity` mean 100).
The auth baseline adds `member_organization_user`, unique on (organization, user), in the
Postgres baseline migration and in `db/d1/0002_member_unique.sql`: the plugin checks for an
existing member in code, the index makes it hold under concurrency. No client
plugin is added in the frontend.

One `session.create.before` hook runs unconditionally:

1. promote the `ADMIN_EMAIL` account (only when that variable is set);
2. if the user has no membership, call the deployment's strategy once; on a result insert the
   `member` row with `on conflict ("organizationId", "userId") do nothing`;
3. return the session with `activeOrganizationId` set to the earliest membership, or null.

| Strategy | Result |
|---|---|
| `joinDefaultTenant(store)` | The organization with slug `default`, role `member`; null and a warning when it is missing. |
| `personalTenant(store)` | A new organization named after the user (slug `personal-<user id>`, the id unchanged), role `owner`. A taken slug is refused, never joined: the admission throws and that session is not created. |
| `noAdmission` | Always null: only users someone added are members. |

Admission runs at session creation, not at user creation, so accounts that existed before the
deployment had tenants are admitted at their next sign-in.

### Endpoints a deployment switches off

`auth/deployment.ts` lists better-auth paths the handler answers with 404 (`disabledPaths`). Where
every user shares one organization, the plugin's member and invitation listings
(`list-members`, `get-full-organization`, `get-active-member-role`, `get-active-member`,
`list-invitations`) are a directory of every user's name and email, readable by any member, and
`leave` would leave a user with no tenant; such a deployment lists them. `set-active`, `list`,
`get-organization` (the organization alone) and the invitee's own invitation reads stay. A
deployment whose organizations are real teams can leave the list empty.

## 7. The default organization

A seed (one per database, §1) inserts `id = 'default'`, `slug = 'default'`, name `Default` with
`on conflict (id) do nothing`, so running it again keeps a renamed row. It is a seed, not a migration, because a
deployment may rename it and the template must not force a tenant into every database. Without it,
sign-in works and every API call answers 403 `NO_TENANT`; the hook logs a warning naming the
missing organization. Running it alone is in the [runbook](../backend/runbook.md).

## 8. As shipped

`auth/deployment.ts` as shipped sets `allowUserToCreateOrganization: false`, `joinDefaultTenant`,
and switches off the six member and invitation endpoints above, because every user joins the one
default organization. A project started from the template changes this file.
