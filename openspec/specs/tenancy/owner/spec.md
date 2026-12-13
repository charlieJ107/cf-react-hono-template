# tenancy/owner Specification

## Purpose
Defines the owner of data, a tenant together with a user, how a request resolves to one owner, and the isolation that every capability storing owned data gives it.

## Requirements

### Requirement: An owner is a tenant and a user
The system SHALL identify the owner of every owned row by a tenant id and a user id together. The tenant id is either the id of a better-auth organization (tenancy/membership) or the user's personal space (`personal:<user id>`); the user id is the better-auth user id. The same user in two tenants is two owners. Wherever another capability says "owner", "the user's" or "per user" about stored data, it means this pair.

#### Scenario: Shape
- **WHEN** a module names an owner
- **THEN** it uses this type, and reference types that embed an owner carry both fields

```ts
/**
 * tenantId: organization.id, or "personal:" + user.id for the user's personal space.
 * ownerId: user.id (the name every row and reference already uses).
 */
type Owner = { tenantId: string; ownerId: string };
```

#### Scenario: One user, two tenants
- **WHEN** user `u` is a member of tenant `t1` and also acts in their personal space
- **THEN** `{ tenantId: "t1", ownerId: "u" }` and `{ tenantId: "personal:u", ownerId: "u" }` are different owners

### Requirement: A request resolves to one owner
`requireAuth` SHALL resolve a signed-in request to one `Owner` before the route runs, and expose it next to the session. The tenant is the session's active organization when the user is a member of it at the time of the request; otherwise the user's personal space. With personal spaces switched off, the fallback is the user's only membership, otherwise the request is refused. A removed member loses the organization with the next request.

#### Scenario: Shape
- **WHEN** a route behind `requireAuth` runs
- **THEN** it reads the owner from the request context, and the errors are

```ts
// c.var.session: { user, session }   (unchanged)
// c.var.owner:   Owner               (ownerId === session.user.id)
//
// 401 UNAUTHORIZED   no session
// 403 NO_TENANT      only with personal spaces off: a session, and no tenant by the rule above
```

#### Scenario: Active organization
- **WHEN** the session's active organization is `t1` and the user is a member of `t1` and `t2`
- **THEN** the owner is `{ tenantId: "t1", ownerId: <user id> }`

#### Scenario: No active organization, one membership
- **WHEN** the session has no active organization (a new session, one switched back with set-active `null`, or a request authenticated by an API key) and the user is a member of exactly `t1`
- **THEN** the owner's tenant is the user's personal space

#### Scenario: No active organization, several memberships
- **WHEN** the session has no active organization and the user is a member of `t1` and `t2`
- **THEN** the owner's tenant is the user's personal space

#### Scenario: Removed from the active organization
- **WHEN** the session's active organization is `t1`, and the user was removed from `t1`
- **THEN** the owner's tenant is the user's personal space

#### Scenario: No membership
- **WHEN** a signed-in user is a member of no organization
- **THEN** every route behind `requireAuth` runs for the user's personal space

#### Scenario: Personal spaces off, no active organization, one membership
- **WHEN** personal spaces are off, the session has no active organization and the user is a member of exactly `t1`
- **THEN** the owner's tenant is `t1`

#### Scenario: Personal spaces off, several or no memberships
- **WHEN** personal spaces are off, the session has no valid active organization, and the user is a member of `t1` and `t2`, or of nothing
- **THEN** the response is 403 `NO_TENANT`

### Requirement: Administrator routes need no tenant
`requireAdmin` SHALL keep checking only the session and the platform `admin` role. Routes behind it act on platform-wide data (for example re-encrypting every stored secret, secrets/cipher) and resolve no owner, so a platform administrator who is a member of no organization can use them.

#### Scenario: An administrator without a membership
- **WHEN** a user with the `admin` role and no membership calls `POST /api/admin/secrets/reencrypt`
- **THEN** the request succeeds

#### Scenario: A tenant's administrator is not a platform administrator
- **WHEN** a user whose role in their organization is `owner` or `admin`, without the platform `admin` role, calls a route behind `requireAdmin`
- **THEN** the response is 403 `FORBIDDEN`

### Requirement: Owned data of one owner is absent for another
Every capability that stores owned data SHALL scope each read and write to one `Owner`. A row of another owner, whether of another user or of the same user in another tenant, is treated exactly as a row that does not exist: it is not listed, not returned, not changed, and not accepted as a reference.

#### Scenario: The same user in another tenant
- **WHEN** user `u` stores owned rows while acting in `t1` (for example changes a setting), then acts in `t2`
- **THEN** in `t2` no list contains those rows, reading one by id answers as for an id that does not exist, and the setting reads as its default

#### Scenario: A reference across tenants
- **WHEN** a write in `t2` names a row of the same user in `t1`
- **THEN** it fails as for a row that does not exist, and nothing is written

#### Scenario: Per-owner singletons
- **WHEN** user `u` changes settings in `t1` and in `t2`
- **THEN** there are two sets of setting overrides, one per tenant

### Requirement: Owned tables carry the tenant in their keys
Every table with an owner column SHALL have `tenant_id`, non-null wherever the owner column is non-null, and a CHECK that a personal tenant id (`personal:` prefix) equals `personal:` followed by that row's owner. Every unique constraint, primary key and composite foreign key that contains the owner column contains `tenant_id` before it. Platform-wide tables have no tenant column. Both migration sets (Postgres, SQLite) follow it.

#### Scenario: Shape
- **WHEN** the migrations have run on an empty database
- **THEN** the tables are divided as follows, and each owned table carries the check

| | Tables |
|---|---|
| `tenant_id` not null | `settings` |
| no tenant column | the better-auth tables (`user`, `session`, `account`, `verification`, `apikey`, `organization`, `member`, `invitation`) |

```sql
-- <owner> is the table's owner column (settings: subject_id). No foreign key from tenant_id to
-- organization: a personal space has no row.
check (substr(tenant_id, 1, 9) <> 'personal:' or tenant_id = 'personal:' || <owner>)
```

#### Scenario: A foreign key across tenants
- **WHEN** a table a project adds references another owned table by a composite foreign key, and a row of `(t2, u)` is written naming a row of `(t1, u)`
- **THEN** the database rejects the write

#### Scenario: A tenant that does not exist
- **WHEN** a `settings` row is written with a `tenant_id` that is neither an organization's id nor a personal space id
- **THEN** the database accepts it: it has no foreign key to check against, and only `requireAuth` chooses tenants, from the session and the memberships

#### Scenario: Another user's personal space
- **WHEN** a `settings` row of subject `u` is written with `tenant_id = 'personal:v'`
- **THEN** the database rejects the write

### Requirement: Work outside a request acts for the stored owner
Work that continues or starts outside the request that caused it (a background job, a scheduled task, work finished during shutdown) SHALL take the owner from the row or the call that started it, never from a session. Changing or losing the session's active organization does not move or interrupt that work.

#### Scenario: The active organization changes while background work runs
- **WHEN** work started for `(t1, u)` is still running and the user's session switches to `t2`
- **THEN** everything that work writes is written for `(t1, u)`

### Requirement: Log records that name the owner name the tenant
A log record that carries `ownerId` SHALL carry `tenantId` next to it.

#### Scenario: A failure of work done for an owner
- **WHEN** a module logs a failure of work done for `(t1, u)` and names the owner
- **THEN** the record has `ownerId: "u"` and `tenantId: "t1"`

### Requirement: Every user has a personal space
The system SHALL give every user a personal space: a tenant whose id is `personal:` followed by the user id, with no row, slug or membership of its own. Nobody else can act in it, and it cannot be created, joined, left, renamed or deleted. It is not an organization: the organization plugin neither lists nor returns it. A deployment can switch personal spaces off in code (tenancy/membership).

#### Scenario: Shape
- **WHEN** a module needs the personal space of a user or must tell one apart from an organization
- **THEN** it uses these, and no organization id starts with the prefix

```ts
/** The tenant id prefix of a personal space. better-auth organization ids never contain ":". */
const PERSONAL_TENANT_PREFIX = "personal:";
/** personalTenantId("u") === "personal:u" */
declare function personalTenantId(userId: string): string;
/** True for a personal space's tenant id, false for an organization's id. */
declare function isPersonalTenant(tenantId: string): boolean;
```

#### Scenario: A consumer without any organization
- **WHEN** a signed-in user who is a member of no organization calls a route behind `requireAuth`
- **THEN** the request succeeds and its owner is `{ tenantId: "personal:<user id>", ownerId: <user id> }`

#### Scenario: Data of the personal space is apart from an organization's
- **WHEN** user `u` changes a setting in their personal space and then acts in organization `t1`
- **THEN** in `t1` the setting reads as its default, and back in the personal space it reads as changed
