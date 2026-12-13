# Spec Delta

## MODIFIED Requirements

### Requirement: Stored overrides belong to a scope
Every stored override SHALL belong to a scope and a subject within it. The only scope is `user`, whose subject is the user id within a tenant (an organization or the user's personal space); one owner never reads or changes another owner's overrides, and the same user has separate overrides in each tenant. Rows are soft-deleted like every table; no operation of this capability deletes a row.

#### Scenario: Shape
- **WHEN** overrides are stored in Postgres
- **THEN** the table is

```sql
create table settings (
  scope       text not null check (scope in ('user')),
  tenant_id   text not null,              -- organization id, or 'personal:' || subject_id (tenancy/owner)
  subject_id  text not null,              -- the user id for scope 'user'
  namespace   text not null,
  value       jsonb not null,             -- overridden members only; {} after every member was reset
  created_at  timestamptz not null default current_timestamp,
  updated_at  timestamptz not null default current_timestamp,
  deleted_at  timestamptz,
  primary key (scope, tenant_id, subject_id, namespace),
  check (substr(tenant_id, 1, 9) <> 'personal:' or tenant_id = 'personal:' || subject_id)
)
```

#### Scenario: Two users
- **WHEN** user A sets `notifications.email` to `false`
- **THEN** user B still reads `true`

#### Scenario: One user, two tenants
- **WHEN** user A sets `notifications.email` to `false` while acting in tenant `t1`
- **THEN** user A still reads `true` in tenant `t2`

### Requirement: The SQLite storage is optimistic per namespace
On SQLite (Cloudflare D1), which has neither interactive transactions nor row locks, the storage SHALL apply a namespace's change optimistically: read the row, merge the change in code, and write it back only if the stored value is still the one read, otherwise read and merge again. A change that lost this race eight times in a row MUST fail the patch with an error and MUST NOT overwrite what another writer stored. A soft-deleted row is revived empty.

#### Scenario: Shape
- **WHEN** overrides are stored in SQLite
- **THEN** the table is

```sql
create table settings (
  scope       text not null check (scope in ('user')),
  tenant_id   text not null,              -- organization id, or 'personal:' || subject_id (tenancy/owner)
  subject_id  text not null,
  namespace   text not null,
  value       text not null,              -- JSON text; overridden members only
  created_at  text not null,              -- ISO 8601, written by the storage
  updated_at  text not null,
  deleted_at  text,
  primary key (scope, tenant_id, subject_id, namespace),
  check (substr(tenant_id, 1, 9) <> 'personal:' or tenant_id = 'personal:' || subject_id)
)
```

#### Scenario: Concurrent patches of different members
- **WHEN** two patches for one owner run at the same time on SQLite, one setting `notifications.email` and one setting `notifications.digestDay`
- **THEN** both values are stored: the patch whose write found the row changed reads it again and merges into what the other stored

#### Scenario: The row keeps changing
- **WHEN** a namespace's row is changed by another writer between the read and the write of eight attempts in a row
- **THEN** the patch rejects with an error naming the namespace, and the row holds what the other writers stored

#### Scenario: A soft-deleted row
- **WHEN** a namespace's row holding `{ "email": false }` was soft-deleted and the owner then sets `digestDay` to `"monday"`
- **THEN** the row is live again and holds only `digestDay`; `email` reads as its default
