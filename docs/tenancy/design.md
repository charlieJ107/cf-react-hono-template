# Design — `tenancy` module

> Durable module design; serves [requirements](requirements.md).

## 1. Files

| File | What it holds |
|---|---|
| `backend/src/tenancy/owner.ts` | `Owner = { tenantId, ownerId }`, `sameOwner`, and the personal space: `PERSONAL_TENANT_PREFIX`, `personalTenantId`, `isPersonalTenant`. No imports. |
| `backend/src/tenancy/store.ts` | The ports `Memberships` (`tenantsOf(userId)`) and `TenancyStore` (that, plus what admission reads and writes), and `createTenancyStore(db, dbType)`, the Kysely implementation over the authentication library's `organization`, `member` and `user` tables, for Postgres and SQLite (Cloudflare D1). |
| `backend/src/tenancy/admission.ts` | `TenantAdmission`, the strategies `joinDefaultTenant` and `noAdmission`, and `admitAndChooseTenant`, the tenancy part of the session hook. |
| `backend/src/auth/deployment.ts` | The deployment's choices: `personalSpaces`, `allowUserToCreateOrganization`, the admission strategy and the switched-off endpoints. |
| `backend/src/auth/options.ts` | The `organization` plugin and the `session.create.before` hook. |
| `backend/src/http/require-auth.ts` | `chooseTenant` and the owner resolution of `requireAuth`. |
| `backend/db/seeds/1792362343212_default_organization.ts`, `backend/db/d1-seeds/default_organization.sql` | The default organization, for Postgres and for D1; only a deployment that uses `joinDefaultTenant` runs them. |

The store is in the core layer, not in `infra/`: the auth options are core code shared
with the authentication CLI and build the session hook from the `db` they are given, so they cannot
import `infra/`. It uses only Kysely, no driver. Each runtime passes a store over its own database
to `createApp` as `AppDeps.memberships`.

One implementation serves both databases. Every write is a single idempotent statement, so
neither needs a transaction and the guarantees are the same on Postgres and on D1, which has no
interactive transactions. The one difference is the time of a new row: `now()` on Postgres, an
ISO 8601 text written by the code on SQLite, as the authentication library stores dates there.

## 2. The owner and the two kinds of tenant

`Owner = { tenantId: string; ownerId: string }` stands at every module boundary where a bare
`ownerId: string` would otherwise be passed. Row types keep `ownerId` and carry `tenantId` beside
it. Reference types that embed an owner stay flat: `{ tenantId, ownerId, key }`, built with
`{ ...owner, key }`. Two positional strings would compile when swapped; one object does not.

The field is `ownerId`, not `userId`: it names the role the user has for the row. A log record
that carries `ownerId` carries `tenantId` beside it.

`tenantId` is one of:

- **a personal space**, `personal:<user id>` (`personalTenantId`). It exists for every user
  without being created: no row, no slug, no membership. Only its user acts in it, so it cannot
  be joined, left, taken or lost. The prefix makes the kind readable without a lookup.
- **an organization**, `organization.id`. better-auth generates alphanumeric ids and the default
  organization's id is `default`, so no organization id contains `:`; a deployment that replaces
  better-auth's id generation keeps it that way.

A personal space is deliberately not a hidden organization: an organization would bring back a
slug that identifies it (which another user could take), a membership the user could leave or be
removed from, and the plugin's listings that would show it.

## 3. Keys

Each owned table has `tenant_id text not null` directly before its owner column, and

```sql
check (substr(tenant_id, 1, 9) <> 'personal:' or tenant_id = 'personal:' || <owner column>)
```

so a personal tenant id appears only on rows of its own user. `substr` and `||` behave the same on
Postgres and SQLite (SQLite's `LIKE` would ignore case). There is no foreign key from `tenant_id`
to `organization`: a personal space has no row to reference. Every primary key, unique constraint,
composite foreign key and index that contains the owner column has `tenant_id` in front of it. The
one owned table of the template is `settings`, with `primary key (scope, tenant_id, subject_id,
namespace)` and the check on `subject_id`. A table a project adds follows the same rule, for example
`unique (tenant_id, owner_id, id)` on a parent and `(tenant_id, owner_id, parent_id) → parent
(tenant_id, owner_id, id)` on its child. Both migration sets (Postgres and D1) carry the same
columns, keys and checks.

- Tables whose primary key is a global id alone keep it; they gain the column, the check and,
  where they reference an owned row, a composite foreign key carrying the tenant.
- `tenant_id` leads the indexes. With equality on both columns the order costs nothing for the
  per-owner reads, and an index that starts with it serves "everything of a tenant".
- Where a table's owner column is nullable, its `tenant_id` is nullable with it.
- No tenant column: platform-wide tables and the authentication library's tables.

What the database no longer checks is that an organization tenant id names an existing
organization. Only `requireAuth` produces tenant ids, from a membership it has just read (§5), and
organizations are never deleted.

`backend/test/tenancy-postgres.ts` (run on demand) runs the whole Postgres migration timeline in a
schema of its own and checks every table against this rule: which tables have the column, its
nullability, the check, that no foreign key hangs on `tenant_id` alone, and that every unique key
and composite foreign key containing the owner column has `tenant_id` before it. It fails on a
table it does not know, so a new table is added to its lists. The D1 migrations have no such
check; they are kept equal by review, and `infra/sqlite/settings.test.ts` exercises the check on
the D1 schema.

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

`requireAuth(auth)` takes `{ api, memberships, personalSpaces }` (`createApp` passes
`deployment.personalSpaces`). After `getSession`, `chooseTenant` picks:

1. the session's `activeOrganizationId`, if the user is still a member of it;
2. otherwise the user's personal space;
3. with personal spaces off instead: the user's only membership, otherwise nothing (403
   `NO_TENANT`).

The memberships (`tenantsOf`, ordered by membership creation) are read only when the session names
an active organization, or when personal spaces are off; a request in the personal space reads
none. They are read on such requests although the session cookie is cached for five minutes,
because the library clears `activeOrganizationId` only on the session that removed a member. An
`activeOrganizationId` that is not one of the user's memberships, whatever it names, is ignored.
`requireAuth` sets `c.var.owner`; `c.var.session` is unchanged.

`requireAdmin` resolves no owner: administrator routes act on platform-wide data. A route behind
it that needs owners reads them from the owned rows or from its path.

## 6. Organizations and admission

The `organization` plugin runs with `allowUserToCreateOrganization` from `deployment.ts` (on as
shipped: the creator becomes the `owner` and the new organization becomes the session's active
one), `disableOrganizationDeletion: true` and a membership limit of `Number.MAX_SAFE_INTEGER` (the
plugin reads `membershipLimit || 100`, so 0 or `Infinity` mean 100). The auth baseline adds
`member_organization_user`, unique on (organization, user), in the Postgres baseline migration and
in `db/d1/0002_member_unique.sql`: the plugin checks for an existing member in code, the index makes
it hold under concurrency. No client plugin is added in the frontend; there is no organization
page yet. Invitations are created without an e-mail until a project sets the plugin's
`sendInvitationEmail`.

One `session.create.before` hook runs unconditionally:

1. promote the `ADMIN_EMAIL` account (only when that variable is set);
2. if the user has no membership, call the deployment's strategy once; on a result insert the
   `member` row with `on conflict ("organizationId", "userId") do nothing`;
3. return the session with `activeOrganizationId` set to null while personal spaces are on (the
   session starts in the personal space; the client switches with the plugin's set-active, and
   back with `organizationId: null`), or to the earliest membership (or null) with them off.

| Strategy | Result |
|---|---|
| `noAdmission` (as shipped) | Always null: the user acts in the personal space until someone adds them to an organization or they create one. |
| `joinDefaultTenant(store)` | The organization with slug `default`, role `member`; null and a warning when it is missing. |

A strategy only joins an organization that exists; it never creates one. Admission runs at session
creation, not at user creation, so accounts that existed before the deployment chose its strategy
are admitted at their next sign-in.

### Endpoints a deployment switches off

`auth/deployment.ts` lists better-auth paths the handler answers with 404 (`disabledPaths`). The
list is empty as shipped: organizations are teams people create or are invited to, so their member
and invitation listings show only people a member works with, and `leave` returns the user to the
personal space. A deployment where every user joins one shared organization (`joinDefaultTenant`)
lists `list-members`, `get-full-organization`, `get-active-member-role`, `get-active-member` and
`list-invitations`, which would otherwise be a directory of every user's name and email readable
by any member, and `leave`.

## 7. The default organization

A seed (one per database, §1) inserts `id = 'default'`, `slug = 'default'`, name `Default` with
`on conflict (id) do nothing`, so running it again keeps a renamed row. It is a seed, not a
migration, because a deployment may rename it and the template must not force an organization into
every database. Only a deployment that uses `joinDefaultTenant` needs it; without it, that strategy
admits nobody and logs a warning naming the missing organization. Running it alone is in the
[runbook](../backend/runbook.md).

## 8. As shipped

`auth/deployment.ts` as shipped sets `personalSpaces: true`, `allowUserToCreateOrganization: true`,
`noAdmission` and an empty `disabledPaths`: a consumer application in which users can also create
and share organizations. A deployment whose users all belong to one organization sets
`joinDefaultTenant`, runs the seed and switches off the endpoints of §6; one that wants no personal
data sets `personalSpaces: false`, so that a request needs an organization. A project started from
the template changes this file.
