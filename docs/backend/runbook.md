# Backend runbook

How to operate the backend's database schema on both targets: running migrations and seeds on
Cloudflare D1 and on Postgres, adding a table to both, changing the Better Auth schema, the
first administrator, and following a failure through the logs.

The template has two migration sets that describe the same tables:

| | Cloudflare D1 | Postgres (Node) |
|---|---|---|
| Migrations | `backend/db/d1/*.sql`, applied in file-name order by `wrangler d1 migrations apply` (`migrations_dir` in `backend/wrangler.jsonc`) | `backend/db/migrations/*.ts`, managed by [kysely-ctl](https://github.com/kysely-org/kysely-ctl) (config: `backend/.config/kysely.config.ts`), recorded only in `kysely_migration` |
| Seed | `backend/db/d1-seeds/default_organization.sql` | `backend/db/seeds/1792362343212_default_organization.ts` |
| Configuration | `backend/wrangler.jsonc` (the binding `DB`); `--remote` needs a `wrangler login` | `DATABASE_URL` in the root `.env`; variables already set in the environment win over the file |

Rules for both:

- A person runs migrations by hand, before the new version of the application starts. CI, a
  deploy, the application and the Docker image never run them.
- The default organization (id and slug `default`) is needed only by a deployment that admits
  users with `joinDefaultTenant`. Such a deployment creates it with the seed, once per database,
  after the first migration. Running it again changes nothing, also after the organization was
  renamed. Without it, that strategy admits nobody and logs a warning
  ([tenancy design](../tenancy/design.md) §7). With the shipped choices, skip it.
- Unpublished migrations that ran only in disposable development databases may be edited or
  removed; reset the development database and apply the current set from empty. Published
  migrations, or migrations applied anywhere that is not disposable, are frozen: a later schema
  change is a new migration. The same holds for generated SQL.

## D1

Run from the repository root (the scripts run `wrangler` in `backend/`).

| Task | Command |
|---|---|
| Apply pending migrations to the local development database | `npm run db:migrate:d1:local` |
| Apply pending migrations to the deployed database | `npm run db:migrate:d1:remote` |
| Create the default organization (`joinDefaultTenant` only) | `npm run db:seed:d1:local` / `npm run db:seed:d1:remote` |
| List applied and pending migrations | `npx wrangler d1 migrations list DB --local` (or `--remote`), in `backend/` |
| Create the deployed database (once) | `npx wrangler d1 create <name>` in `backend/`, then put the returned id into `d1_databases[0].database_id` of `backend/wrangler.jsonc` |
| Run one statement | `npx wrangler d1 execute DB --local --command "select …"` (or `--remote`), in `backend/` |

- The local database is a file under `backend/.wrangler/state`, shared by `wrangler d1 … --local`
  and by the Cloudflare dev server (`npm run dev`). It needs no Cloudflare account.
- D1 migrations have no `down`. To reset the local database, stop the dev server, delete
  `backend/.wrangler/state`, and apply the migrations and the seed again. There is no reset for a
  deployed database.
- A new migration is the next numbered file in `backend/db/d1/` (`0004_<name>.sql`, …), written by
  hand or created empty with `npx wrangler d1 migrations create DB <name>` in `backend/`. Files
  whose names do not start with a number are ignored by the tests' schema loader;
  `db/_generated.d1.sql` is the better-auth generator's output and is not committed.

## Postgres

| Task | Command |
|---|---|
| Apply all pending migrations | `npm run db:migrate` (repo root) |
| Create the default organization (`joinDefaultTenant` only) | `npm run db:seed` (repo root; it is the only seed). To run it alone when a project has added other seeds: `npm exec -w backend -- kysely seed:run --specific 1792362343212_default_organization` |
| List applied / pending | `npx kysely migrate:list` (in `backend/`) |
| Create a migration | `npx kysely migrate:make <name>` (in `backend/`) |
| Roll back the last one (dev only) | `npx kysely migrate:down` (in `backend/`) |

- The development database is whatever `DATABASE_URL` in the root `.env` points at.
- To reset it, make that database empty (drop and recreate it, or its schema), then run
  `npm run db:migrate` and the seed. If the server holds other databases, their data is outside
  this application's reset scope. Keep credentials out of command output and documentation. This
  does not apply to production databases.
- Each migration's `down` drops what its `up` created, for disposable databases only.

## Adding a table

A table is added to both sets in the same change:

1. Postgres: `npx kysely migrate:make <name>` in `backend/`, then write `up` and `down`.
2. D1: the next numbered `.sql` file in `backend/db/d1/` with the same table in SQLite's terms:
   JSON as `text`, times as `text` holding ISO 8601 written by the code (D1 binds no `Date`),
   booleans as `integer`.
3. An owned table has `tenant_id text not null` directly before its owner column, in every key
   that contains the owner column, and the check
   `check (substr(tenant_id, 1, 9) <> 'personal:' or tenant_id = 'personal:' || <owner column>)`;
   no foreign key to `organization` ([tenancy design](../tenancy/design.md) §3). Add the table to `tenantNotNull` or `platformWide`
   in `backend/test/tenancy-postgres.ts`, which fails on a table it does not know.
4. Write the storage for both databases (`infra/postgres/`, `infra/sqlite/`) and run one contract
   suite against both. The SQLite tests load every file of `db/d1/` automatically.
5. Apply: `npm run db:migrate:d1:local` and `npm run db:migrate`.

On D1 a write that spans several statements is not atomic ([design](../design.md) §4): design it
as one statement or as idempotent steps.

## Better Auth schema changes

Better Auth owns the shape of its tables (`user`, `session`, `account`, `verification`,
`apikey`, `organization`, `member`, `invitation`, plus plugin columns), but it **never changes
the database itself**: its `auth generate` command only produces the SQL difference between what
the current configuration needs and what a database already has. That SQL becomes a migration in
each set.

Never run `auth migrate` (it would bypass both migration sets) or `auth init` (it
scaffolds a module-scope singleton that does not fit this codebase).

### Inputs

- `backend/src/auth/options.ts` — `createAuthOptions()`, the single source of Better
  Auth options. Both runtimes and both CLI entries use it, so the CLI sees exactly the
  production plugin set.
- `backend/auth.ts` — CLI entry for Postgres, discovered automatically. It builds an instance
  against `DATABASE_URL`.
- `backend/auth.d1.ts` — CLI entry for SQLite (`npm run auth:generate:d1 -w backend`). It builds
  an instance over a throw-away local SQLite file (`backend/.auth-schema.sqlite`, or the path in
  `AUTH_D1_SCHEMA_DB`), because the D1 binding does not exist outside a request.

Application code imports neither entry.

A change of the options (a plugin, a user field) goes through **both** procedures below.

### Procedure: Postgres

Run steps 2–5 in `backend/`.

1. Change `createAuthOptions()`.
2. Make sure the dev database is at the latest migration: `npx kysely migrate:latest`.
3. Create the migration that will carry the change:
   `npx kysely migrate:make auth_<what>` → `db/migrations/<prefix>_auth_<what>.ts`.
4. Generate the SQL difference **into a file named after that migration**:

   ```bash
   npx auth generate --output db/sql/<prefix>_auth_<what>.sql --yes
   ```

   If the CLI answers "Your schema is already up to date", the change needs no schema
   migration — delete the migration from step 3.
5. Make the migration execute that file verbatim (do not copy SQL by hand), following
   `db/migrations/*_auth_baseline.ts`:

   ```ts
   import { readFile } from 'node:fs/promises'
   import { type Kysely, sql } from 'kysely'

   const generatedSql = new URL('../sql/<prefix>_auth_<what>.sql', import.meta.url)

   export async function up(db: Kysely<any>): Promise<void> {
     await sql.raw(await readFile(generatedSql, 'utf8')).execute(db)
   }
   ```

   `down` is optional and hand-written (the generated SQL has no rollback).
6. Apply and confirm: `npm run db:migrate`, then run `npx auth generate` again — it
   must report **"Your schema is already up to date."**

kysely-ctl warns about every non-TypeScript file inside the migrations folder, so the generated
SQL sits next to it in `backend/db/sql/`, one file per migration with the same name.

### Procedure: D1

Run in `backend/`. The generator compares the options with the throw-away SQLite file, so that
file must first hold the current D1 schema.

1. Load the current migrations into a fresh throw-away file:

   ```bash
   rm -f .auth-schema.sqlite
   node --input-type=module -e 'import { DatabaseSync } from "node:sqlite"; import { readdirSync, readFileSync } from "node:fs"; const db = new DatabaseSync(".auth-schema.sqlite"); for (const f of readdirSync("db/d1").filter((n) => /^\d+_.*\.sql$/.test(n)).sort()) db.exec(readFileSync("db/d1/" + f, "utf8"));'
   ```

2. Generate the difference: `npm run auth:generate:d1`. It writes `db/_generated.d1.sql`, or
   answers "Your schema is already up to date" (then there is nothing to add).
3. Move the output to the next numbered migration, `db/d1/<number>_auth_<what>.sql`, with a
   comment line saying it is generated and frozen (see `0001_auth_baseline.sql`). Do not edit the
   SQL by hand, and do not leave a generated file in `db/d1/`: that folder is where `wrangler`
   looks for migrations.
4. Delete `.auth-schema.sqlite`, apply with `npm run db:migrate:d1:local` (repo root), and run
   `npm test`: the SQLite tests run on the new schema.

Repeating steps 1–2 afterwards must answer "Your schema is already up to date."

### Regenerating the baselines (unpublished only)

While the auth baselines are unpublished, a plugin change may instead regenerate them.

- Postgres: with `DATABASE_URL` pointing at a database that has no tables (the development
  database right after a reset), run in `backend/`:

  ```bash
  npx auth generate --output db/sql/1792362343211_auth_baseline.sql --yes
  ```

  The migration executes that file and then adds what the generator does not emit: the unique
  index `member_organization_user` on `member ("organizationId", "userId")`.
- D1: in `backend/`, delete `.auth-schema.sqlite` so the generator starts from an empty file,
  run `npm run auth:generate:d1`, and replace the statements of `db/d1/0001_auth_baseline.sql`
  with the output, keeping its header comment. The unique index stays in
  `0002_member_unique.sql`.

Then reset and migrate each development database and check that the generator reports the
schema up to date.

## The first admin

A new deployment has no administrator. Set `ADMIN_EMAIL` to the first administrator's email
before the first sign-in (in `.env`, or as a Worker variable): the account created with that
email gets the role `admin`. An account that already exists is promoted at its next sign-in; its
session cookie caches the user for five minutes, so sign out and in again if the role has not
arrived. With OIDC sign-in the email is the one the provider asserts. With email and password
sign-in switched on, anyone could sign up with that address, so only an account whose email is
verified is promoted: sign in with OIDC, or add email verification first; a password sign-up of
the template is not verified and is not promoted. Removing the variable does not take the role back; later admins are set by an
admin through Better Auth's admin API.

## Following a failure from a request id

Every `/api` response carries `X-Request-Id`. The id is the request's own `X-Request-Id` when a
client or a proxy in front sent one of 1–255 characters of letters, digits, `_`, `-` and `=`;
otherwise the server generated a UUID. Every log record written while the request was handled
has the property `requestId` with that id, also records written by work the request started.

To follow a reported failure:

1. Take the `X-Request-Id` from the failing response (the browser's network panel, or the
   proxy's log when the proxy sets the header).
2. Find the records with that `requestId`.
   - Node in production: every line is a JSON object, so for example
     `docker logs <container> 2>&1 | grep '"requestId":"<id>"'`.
   - Node in development: each readable record prints its properties, `requestId` first, on the
     lines below its message line, so search for `requestId: '<id>'`.
   - Cloudflare: every record is a JSON line in Workers Logs; filter by `requestId` in the
     dashboard, or watch live with `npx wrangler tail` in `backend/`.
3. The `app.http` record gives method, path, status and duration; an unexpected 500 has a second
   `app.http` record with the error and its stack.

Cloudflare does not set `X-Request-Id` by default (it sends `CF-Ray`). Until something in front
is configured to set it, the id is the browser's when it sends one and otherwise the server's.
