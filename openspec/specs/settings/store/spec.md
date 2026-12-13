# settings/store Specification

## Purpose
How modules declare the settings a user can choose, how a setting's value is resolved from what the user changed and the defaults in code, and how those changes are stored per scope on each of the two databases (Postgres and SQLite, that is Cloudflare D1).

The examples use a namespace `notifications` with the members `email` (a boolean, default `true`) and `digestDay` (a text or `null`, default `null`). It stands for any namespace a module declares; the template registers none.

## Requirements

### Requirement: A module declares its settings as a namespace with defaults
A module SHALL declare its settings as one namespace: a name and a set of members, each with a type and a default. The settings module knows no namespace by itself and imports no other module. A member that accepts `null` must have `null` as its default; declaring one with another default fails when the definition is created.

#### Scenario: Shape
- **WHEN** a module declares and reads settings
- **THEN** it uses this API

```ts
// `shape` is a zod raw shape in which every member has `.default(...)`.
// Namespace: /^[a-z][a-z0-9-]{0,31}$/. Member keys: /^[a-zA-Z][a-zA-Z0-9]{0,63}$/.
function defineSettings<N extends string, S extends z.ZodRawShape>(namespace: N, shape: S): SettingsDefinition<N, S>;

type Values<D> = /* the output type of D's shape: every member present */;
type Patch<D> = { [K in keyof Values<D>]?: Values<D>[K] | null };   // null resets the member

/** One namespace as a client sees it. `overridden` is sorted and lists the members with a valid stored value. */
type NamespaceView<D> = { values: Values<D>; overridden: (keyof Values<D>)[] };

interface Settings<Registry extends readonly SettingsDefinition[]> {
  /** The resolved values of one namespace for an owner (a user in a tenant, tenancy/owner). */
  get<D extends Registry[number]>(owner: Owner, definition: D): Promise<Values<D>>;
  /** Every registered namespace for an owner. */
  view(owner: Owner): Promise<{ [D in Registry[number] as D["namespace"]]: NamespaceView<D> }>;
  /**
   * Applies a patch to any subset of namespaces and returns the view after it. Atomic across
   * namespaces on Postgres; on SQLite see "The SQLite storage is optimistic per namespace".
   */
  patch(owner: Owner, patch: { [D in Registry[number] as D["namespace"]]?: Patch<D> }): Promise</* same as view */>;
}
```

#### Scenario: A nullable member with a non-null default
- **WHEN** a definition declares a member that accepts `null` with a default other than `null`
- **THEN** `defineSettings` throws, so the application does not start

#### Scenario: Two definitions with one namespace
- **WHEN** a registry holds two definitions with the same namespace
- **THEN** creating the settings module throws

### Requirement: A value is the user's override or the default
Reading SHALL resolve each member to the user's stored value when one exists and fits the member's type, and to the member's default otherwise. A user with nothing stored has every default. Defaults are never written to storage by a read.

#### Scenario: Never changed
- **WHEN** a user who never changed a setting reads namespace `notifications`
- **THEN** every member has its default and `overridden` is empty, and no row exists for the user

#### Scenario: A default changes in code
- **WHEN** a member's default changes in a later version and a user never overrode that member
- **THEN** the user reads the new default

#### Scenario: A stored value that no longer fits
- **WHEN** a stored value fails the member's current type (for example a string where the member became a boolean)
- **THEN** the member resolves to its default, is not listed in `overridden`, and the read succeeds

#### Scenario: A stored key no definition knows
- **WHEN** storage holds a key or a namespace that no registered definition declares
- **THEN** reads ignore it and leave it stored

### Requirement: A patch changes only the members it names
`patch` SHALL store each given non-null value as the user's override, remove the override of each member given as `null`, and leave every other member untouched. A value equal to the default is stored as an override. On Postgres, patches of several namespaces apply together or not at all; SQLite does not give this. On both, two concurrent patches that name different members both take effect.

#### Scenario: Set, then reset
- **WHEN** a user sets `notifications.email` to `false` and later patches it with `null`
- **THEN** after the first patch `email` is `false` and listed in `overridden`; after the second it is the default and not listed

#### Scenario: Concurrent patches
- **WHEN** two patches for one user run at the same time, one setting `notifications.email` and one setting `notifications.digestDay`
- **THEN** both values are stored

#### Scenario: Invalid patch
- **WHEN** a patch names an unknown namespace or member, or a value that fails the member's type
- **THEN** `patch` rejects with `AppError` 400 `INVALID_REQUEST` whose issues carry the path, and nothing is stored, also when another namespace of the same patch is valid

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

### Requirement: A SQLite patch of several namespaces is not atomic
On SQLite the storage SHALL open no transaction: the namespaces of one patch are written one after another, each as described above. The whole patch is still validated before anything is stored, so only a storage failure can leave it half applied: when a later namespace fails, the namespaces written before it stay changed and the patch rejects.

#### Scenario: A failure between two namespaces
- **WHEN** a patch names namespaces `a` and `b` on SQLite, the change of `a` is written and the change of `b` then fails
- **THEN** the patch rejects and the change of `a` remains stored

#### Scenario: The same patch on Postgres
- **WHEN** the same failure happens on Postgres
- **THEN** neither namespace is changed
