# tenancy/owner Specification

## Purpose
Defines the owner of data, a tenant together with a user, how a request resolves to one owner, and the isolation that every capability storing owned data gives it.

## Requirements

### Requirement: An owner is a tenant and a user
The system SHALL identify the owner of every owned row by a tenant id and a user id together. The tenant id is the id of a better-auth organization (tenancy/membership); the user id is the better-auth user id. The same user in two tenants is two owners. Wherever another capability says "owner", "the user's" or "per user" about stored data, it means this pair.

#### Scenario: Shape
- **WHEN** a module names an owner
- **THEN** it uses this type, and reference types that embed an owner carry both fields

```ts
/** tenantId: organization.id. ownerId: user.id (the name every row and reference already uses). */
type Owner = { tenantId: string; ownerId: string };
```

#### Scenario: One user, two tenants
- **WHEN** user `u` is a member of tenants `t1` and `t2`
- **THEN** `{ tenantId: "t1", ownerId: "u" }` and `{ tenantId: "t2", ownerId: "u" }` are different owners

### Requirement: A request resolves to one owner
`requireAuth` SHALL resolve a signed-in request to one `Owner` before the route runs, and expose it next to the session. The tenant is the session's active organization when the user is a member of it at the time of the request; otherwise the user's only membership; otherwise the request is refused. The membership is read on every request, so a removed member loses access with the next request.

#### Scenario: Shape
- **WHEN** a route behind `requireAuth` runs
- **THEN** it reads the owner from the request context, and the errors are

```ts
// c.var.session: { user, session }   (unchanged)
// c.var.owner:   Owner               (ownerId === session.user.id)
//
// 401 UNAUTHORIZED   no session
// 403 NO_TENANT      a session, and no tenant by the rule above
```

#### Scenario: Active organization
- **WHEN** the session's active organization is `t1` and the user is a member of `t1` and `t2`
- **THEN** the owner is `{ tenantId: "t1", ownerId: <user id> }`

#### Scenario: No active organization, one membership
- **WHEN** the session has no active organization (for example a request authenticated by an API key) and the user is a member of exactly `t1`
- **THEN** the owner's tenant is `t1`

#### Scenario: No active organization, several memberships
- **WHEN** the session has no active organization and the user is a member of `t1` and `t2`
- **THEN** the response is 403 `NO_TENANT`

#### Scenario: Removed from the active organization
- **WHEN** the session's active organization is `t1`, and the user was removed from `t1` and is still a member of exactly `t2`
- **THEN** the owner's tenant is `t2`

#### Scenario: No membership
- **WHEN** a signed-in user is a member of no organization
- **THEN** every route behind `requireAuth` answers 403 `NO_TENANT`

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
Every table with an owner column SHALL have `tenant_id`, a foreign key to `organization (id)` with `ON DELETE RESTRICT`, non-null wherever the owner column is non-null. Every unique constraint, primary key and composite foreign key that contains the owner column contains `tenant_id` before it, so the database rejects a row that references another owner's row. Platform-wide tables have no tenant column. Both migration sets (Postgres, SQLite) follow it.

#### Scenario: Shape
- **WHEN** the migrations have run on an empty database
- **THEN** the tables are divided as follows

| | Tables |
|---|---|
| `tenant_id` not null | `settings` |
| no tenant column | the better-auth tables (`user`, `session`, `account`, `verification`, `apikey`, `organization`, `member`, `invitation`) |

#### Scenario: A foreign key across tenants
- **WHEN** a table a project adds references another owned table by a composite foreign key, and a row of `(t2, u)` is written naming a row of `(t1, u)`
- **THEN** the database rejects the write

#### Scenario: A tenant that does not exist
- **WHEN** a `settings` row is written with a `tenant_id` that is no organization's id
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
