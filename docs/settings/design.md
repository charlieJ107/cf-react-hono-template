# Design — `settings` module

> Durable module architecture; inherits [root design](../design.md) §4, §11 and §12.
> Binding contracts: `settings/store`, `settings/http-api`, `settings/console`.

## 1. Shape

```text
features a project adds            declare a namespace: defineSettings("notifications", { email, digestDay })
   │                                 read a value: settings.get(owner, notificationSettings)
   ▼
backend/src/settings-registry.ts   every namespace, in page order; gives /api/settings its RPC types
   ▼
modules/settings/index.ts          defineSettings, createSettings → get / view / patch, the repository port
   ▲
infra/postgres/settings.ts         Postgres implementation (Node runtime)
infra/sqlite/settings.ts           SQLite implementation (Cloudflare D1 runtime)
```

- `defineSettings(namespace, shape)` takes a zod shape whose every member has `.default(...)`.
  It checks the namespace (`/^[a-z][a-z0-9-]{0,31}$/`) and member keys
  (`/^[a-zA-Z][a-zA-Z0-9]{0,63}$/`) and refuses a member that accepts `null` with a default
  other than `null` (in a patch `null` means reset, §4). Nullability and the
  default are found by probing the schema (`safeParse(null)`, `parse(undefined)`), not by reading
  zod internals.
- `createSettings({ repository, definitions })` refuses two definitions with one namespace and
  returns `get` (one namespace's values), `view` (every namespace with its `overridden` members)
  and `patch`.
- The module imports no other module. `createApp` receives it as `AppDeps.settings`; the Node
  runtime builds it over Postgres, the Cloudflare runtime over D1, tests over the in-memory
  repository in `backend/test/settings.ts`.
- The registry is empty as shipped (`settingsDefinitions = []`): `GET /api/settings` answers
  `{ settings: {} }` and the Settings page shows no section.

All three repositories pass the same contract suite (`backend/test/settings-contract.ts`): the
in-memory one and the SQLite one in CI (`src/infra/sqlite/settings.test.ts`, on an in-memory
SQLite database holding the D1 schema), the Postgres one by hand with
`node --env-file=.env --import tsx backend/test/settings-postgres.ts --allow-remote`, which
works in a schema of its own and drops it.

## 2. Storage

```sql
-- Postgres
settings (scope, tenant_id, subject_id, namespace, value jsonb, created_at, updated_at, deleted_at,
          primary key (scope, tenant_id, subject_id, namespace))
-- SQLite (D1): the same columns; value is JSON text, the three times are ISO 8601 text
```

One row per scope, tenant, subject and namespace, holding only the members the subject changed;
`{}` once every member was reset. `scope` is `user` (a CHECK). `tenant_id` is the tenant the
user acts in, an organization or the user's personal space (no foreign key; a CHECK keeps a
personal tenant to its own subject, [tenancy](../tenancy/design.md) §3), so the same user
has separate overrides in each tenant; `get`, `view` and `patch` take an `Owner`. `subject_id`
is the user id, with no foreign key, because a platform row has no subject. `tenant_id` is not
null; a later platform scope has no tenant, and that change relaxes the column and decides its
key (this is not a decision against platform scope).

On Postgres the times have database defaults; on SQLite the storage writes them, because D1
binds no `Date`.

## 3. Reading

Each member is resolved on its own: a stored value that parses with the member's type (without
its default) is the value and the member is listed in `overridden`; anything else is the
default. One bad member never fails a read or hides the others. Keys and namespaces no
definition knows are not read and not removed. A read writes nothing.

## 4. Changing

A patch names members of any namespaces; a value sets a member, `null` resets it. The module
validates the whole patch against the registry first (strict at every level, each member its
own type, made nullable) and rejects with 400 `INVALID_REQUEST`, issues carrying the path,
before anything is stored. It then hands the repository, per namespace, the members to set and
the members to reset. What the repository guarantees differs by database.

### Postgres

Each namespace is one statement:

```sql
insert into settings (scope, tenant_id, subject_id, namespace, value) values ('user', $1, $2, $3, $set)
on conflict (scope, tenant_id, subject_id, namespace) do update
  set value = (case when settings.deleted_at is null then settings.value else '{}' end || excluded.value) - $reset::text[],
      updated_at = current_timestamp, deleted_at = null
```

The row lock orders two patches of one row, and each merges into what the other committed, so
concurrent patches of different members both take effect without a read-modify-write in the
application. A soft-deleted row is revived empty. Several namespaces run in one transaction,
and the result is read back inside it: a patch applies all or nothing.

### SQLite (Cloudflare D1)

D1 has neither interactive transactions nor row locks, so the merge happens in code and the
write is conditional:

1. read the namespace's row;
2. merge `set` into its value (an absent or soft-deleted row counts as `{}`) and remove `reset`;
3. write it back only if the row is still what was read (`update … where value = <read value> and
   deleted_at is <read deleted_at>`), or insert it with `on conflict … do nothing` when there was
   no row;
4. if nothing was written, another writer got there first: start again at 1.

After eight lost attempts the patch fails with an error; it never overwrites what another writer
stored. The guarantees, compared:

| | Postgres | SQLite (D1) |
|---|---|---|
| Concurrent patches of different members of one namespace | both take effect | both take effect |
| A namespace under constant concurrent change | waits on the row lock | fails after eight attempts, nothing overwritten |
| A patch of several namespaces | one transaction: all or nothing | written one after another: a failure in between leaves the earlier namespaces changed |
| The answer of `patch` | read inside the transaction | read after the writes; may already include a later writer's change |
| A soft-deleted row | revived empty | revived empty |

The weaker cross-namespace guarantee is accepted: validation happens before the first write, so
only a storage failure or the retry limit can stop a patch halfway, and each namespace is still
consistent by itself. The web client patches one member at a time (§6).

## 5. Routes

`GET /api/settings` returns `{ settings: { <namespace>: { values, overridden } } }` for every
registered namespace. `PATCH /api/settings` takes the same patch as the module, refuses a body
that names no member (`{}`, `{ notifications: {} }`), and answers like `GET`. The body schema is
built from the registry by `patchSchema` and cast to the mapped patch type, because a generated
zod shape would otherwise infer as a plain record and lose the per-namespace types in the web
client.

## 6. Frontend

- `features/settings/`: `useSettings()` (SWR key `/api/settings`), `patchSettings(patch)` and
  `saveSettings(patch)`, `SettingRow` (label, description, control, "Reset to default" while
  overridden) and `SettingsPage`.
- `patchSettings` writes through the global SWR `mutate` with optimistic data (a set member takes
  its value and is overridden; a reset member stops being overridden and keeps its shown value
  until the answer brings the default, which the client does not know), rolls back on failure and
  takes the answer as the cache without another read. `saveSettings` adds the toast "The setting
  was not saved."
- The page names no feature. `app/settings-sections.ts` lists the sections (like `app/nav.ts`),
  and the router hands them to the page. The page is at `/settings`, reached from the user menu.
- Every view of a setting selects from the one cache.

## 7. Adding a setting

- A member of an existing namespace: one line in that feature's definition and a control in its
  section. No migration, no route.
- A new namespace: the feature's definition file, one line in `settings-registry.ts`, its section
  component and one line in `app/settings-sections.ts`.
- A member that accepts `null` must default to `null`.
