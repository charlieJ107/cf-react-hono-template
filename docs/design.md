# Design — cf-react-hono-template

> Durable layer. The architecture of the template: its shape, its boundaries, the module map and
> the alternatives that were rejected. Serves [requirements](requirements.md) under
> [philosophy](philosophy.md). Commands and day-to-day conventions are in
> [`AGENTS.md`](../AGENTS.md); operating procedures in the [runbook](backend/runbook.md).

---

## 1. Overall shape

```text
browser ── React SPA (frontend/) ── typed Hono RPC client ──▶ /api/*

                         backend/src
        ┌────────────────────────────────────────────────────┐
        │ core (Web-standard APIs only)                      │
        │   app.ts  createApp(deps)                          │
        │   routes/  http/  config/  auth/  tenancy/         │
        │   secrets/  modules/                               │
        └───────────────▲───────────────────▲────────────────┘
                        │ deps              │ deps
        runtime/cloudflare/entry.ts   runtime/node/api.ts
          Worker, D1 binding            Node server, pg pool
          infra/d1, infra/sqlite        infra/postgres
```

One repository, two npm workspaces. `frontend/` is a React single-page app. `backend/` is a Hono
API whose core knows no platform; a runtime per platform builds the drivers and hands them to
`createApp`. In production both targets serve the built SPA and the API from one origin.

## 2. Layers

| Layer | Folders | May use |
|---|---|---|
| Core | `src/app.ts`, `src/settings-registry.ts`, `src/{routes,http,config,auth,tenancy,secrets,modules}` | Web-standard APIs, Hono, Kysely's query builder, zod, better-auth, LogTape. No `infra/`, no `runtime/`, no `node:*`, no Workers bindings, no `process`. |
| Infra | `src/infra/postgres`, `src/infra/d1`, `src/infra/sqlite` | Drivers and the storage implementations for one database each. Implements interfaces the core declares. |
| Runtime | `src/runtime/cloudflare`, `src/runtime/node` | Everything of its platform. Reads configuration, builds infra, calls `createApp(deps)`, serves. |

Dependencies point one way: runtime → infra → core. The core receives what it needs through
`AppDeps` (`app.ts`) and through function arguments; it never constructs a driver.

The boundary is enforced twice:

- **By the compiler.** The backend is four TypeScript projects (`tsconfig.json` only references
  them). `tsconfig.core.json` compiles the core with `lib: ["ES2023", "WebWorker"]` and
  `types: []`, so a Node or Workers global does not type-check there. `tsconfig.node.json`
  builds the Node runtime to `dist/`. `tsconfig.cloudflare.json` checks the Worker entry and the
  D1 dialect against the generated Worker types (`worker-configuration.d.ts`); the Worker itself
  is bundled by Vite. `tsconfig.tools.json` checks CLI entries, migrations, seeds and tests.
- **By the linter.** `no-restricted-imports` forbids `infra/`, `runtime/` and `node:*` in the
  core, and gives each module under `modules/` an allow-list of the sibling modules it may
  import (§12).

`tenancy/store.ts` is in the core although it runs SQL: it uses only Kysely's builder on the
`db` it is given, and the auth options (core code shared with the better-auth CLI) need it.

## 3. Runtimes

### 3.1 Cloudflare Workers

`runtime/cloudflare/entry.ts` is the Worker's `fetch` handler, configured by
`backend/wrangler.jsonc`.

- Bindings exist only inside a request, so the application is assembled on the first request of
  each isolate and kept for that isolate.
- Configuration is the Worker's variables and secrets (`vars` in `wrangler.jsonc`,
  `wrangler secret put`, `backend/.dev.vars` in development), validated by the same `parseEnv`
  as on Node.
- The database is the D1 binding `DB` through `infra/d1/dialect.ts`.
- Static assets are served by the platform (`assets` in `wrangler.jsonc`, with single-page
  fallback). Only `/api/*` reaches the Worker first.
- Logs are one JSON object per line on the console, which Workers Logs collects. The logging
  context uses `node:async_hooks`; Node.js compatibility is on by default from compatibility date
  2026-08-04, so `wrangler.jsonc` sets no `nodejs_compat` flag.
- Build and development go through Vite with the Cloudflare plugin
  (`frontend/vite.config.cloudflare.ts`): one process serves the SPA and runs the Worker, and
  one build produces both.

### 3.2 Node

`runtime/node/api.ts` is a Node process.

- Configuration is `process.env` (the root `.env` in development).
- The database is Postgres through a `pg` pool (`infra/postgres/db.ts`).
- With `STATIC_ROOT` set it serves the built SPA from the same origin, falling back to
  `index.html`; the `Dockerfile` builds one image that does so.
- Logs are JSON lines when `NODE_ENV=production`, otherwise a readable line per record with its
  properties indented below it.
- On SIGTERM or SIGINT it closes the HTTP server, then the pool.
- In development Vite (`frontend/vite.config.ts`) serves the SPA on port 5173 and proxies `/api`
  to this process on port 3000.

### 3.3 What both share

The same `createApp`, the same routes, the same auth options, the same contract tests. A member
added to `AppDeps` is built in both runtime files; a storage has an implementation for each
database.

## 4. Databases

There are two migration sets, and each table exists in both.

| | Postgres (Node) | D1 (Cloudflare) |
|---|---|---|
| Migrations | `backend/db/migrations/*.ts`, kysely-ctl, recorded in `kysely_migration` | `backend/db/d1/*.sql`, applied by `wrangler d1 migrations apply` |
| Auth schema | `auth generate` through `backend/auth.ts` into `db/sql/`, executed by a migration | `auth generate` through `backend/auth.d1.ts`; the output is kept as a numbered file of `db/d1/` |
| Default organization (`joinDefaultTenant` only) | seed `db/seeds/…_default_organization.ts` | seed `db/d1-seeds/default_organization.sql` |
| JSON | `jsonb` | text holding JSON |
| Times | `timestamptz` | ISO 8601 text, written by the code |
| Transactions | yes | no interactive transactions |

D1 is SQLite reached one statement (or one batch) at a time; a transaction cannot stay open
across statements, and there are no row locks. The template does not hide this
([philosophy](philosophy.md) clause 2):

- **The D1 dialect refuses to begin a transaction.** `infra/d1/dialect.ts` throws; a silent
  no-op would let code believe it has atomicity and isolation it does not have.
- **Better Auth runs without transactions on SQLite** (`transaction: false` in the auth options).
  Its multi-statement writes are not atomic there.
- **Settings are optimistic per namespace on SQLite.** `infra/sqlite/settings.ts` reads a
  namespace's row, merges in code, and writes back only if the stored value is unchanged,
  retrying up to eight times and then failing without overwriting. Concurrent patches of
  different members both take effect, as on Postgres. A patch that names several namespaces is
  one transaction on Postgres and a sequence of independent writes on SQLite, so a failure in
  between leaves the earlier namespaces changed ([settings design](settings/design.md) §4).
- **Tenancy writes are the same on both.** Adding a member at admission is a single idempotent
  statement (`on conflict … do nothing`); neither database needs a transaction for it. A
  personal space is written nowhere: it has no row.

A feature that needs several statements to succeed together is designed, on D1, as one statement
or as idempotent steps, or it states that its guarantee is weaker there.

Tests of the SQLite implementations run in CI against the real D1 schema: an in-memory SQLite
database (Node's built-in `node:sqlite`) executes every file of `db/d1/` in order. This checks
the SQL and the schema, not D1's own behaviour. The Postgres implementations are checked on
demand by scripts that work in a schema of their own on a real database
([`AGENTS.md`](../AGENTS.md), "测试").

Every owned table carries `tenant_id` in front of its owner column in every key
([tenancy design](tenancy/design.md) §3). Migrations are run by a person; nothing runs them
automatically.

## 5. Authentication and tenancy

Better Auth is the only store of users, sessions, organizations and memberships. Its options
have one source, `auth/options.ts`, used by both runtimes and by the CLI entries, so the schema
`auth generate` sees is the schema production uses. Plugins: `admin`, `organization`, `apiKey`,
`bearer`, and `genericOAuth` for the OIDC provider when its client id and secret are set.

What a deployment chooses is code, not environment: `auth/deployment.ts` holds whether email
and password sign-in is on, whether users have personal spaces, whether users may create organizations, the admission strategy and
the organization endpoints switched off. The frontend mirrors the one choice it shows
(`features/auth/deployment.ts`).

A tenant is the user's personal space or an organization. Every signed-in request resolves to
one owner, a tenant and a user, in `requireAuth` (the active organization if the user is still a
member of it, otherwise the personal space); routes reach owned data only through it. Details:
[tenancy design](tenancy/design.md).

## 6. Secrets and configuration

- Every environment variable is parsed in `config/env.ts` by `parseEnv(source)`, which does not
  read the environment itself: Node passes `process.env`, the Worker passes its `env`.
  `DATABASE_URL` is optional in the schema and required by the Node runtime at startup.
- Secrets the application must hand back to an outside system are sealed by `secrets/`
  ([secrets design](secrets/design.md)), with keys derived from the Better Auth secrets and a
  salt fixed in code. The template has no consumer of it yet.
- No secret is logged. A caught error is reduced (`http/log-error.ts`) before it reaches a log
  record.

## 7. Frontend

- React 19 with React Router 8 used as a routing library (no framework mode, no loaders).
  `/` is the landing page for signed-out visitors; everything else is behind `RequireAuth` and
  loads the app shell lazily.
- `src/app/` holds the router, the brand, the navigation registry and the list of settings
  sections; `src/features/<feature>/` holds each feature; `src/api/` the RPC client and SWR
  configuration; `src/platform/` what depends on the host.
- UI is shadcn (`base-vega`, Base UI) with Tailwind CSS 4; generated components are not edited.
- The session comes from Better Auth's client; other data from SWR hooks keyed by API path.

## 8. Contract between frontend and backend

- The frontend imports `AppType` from the backend's source (`backend/app`) and calls
  `hc<AppType>()`. No generated client, no build step between them.
- Requests are validated with zod (`http/validate.ts`), which also refuses strings holding
  U+0000 or an unpaired surrogate.
- Every non-2xx JSON response under `/api` is `{ code, message, issues? }`. Routes throw
  `AppError`; `onError` turns it into the response. An unexpected error answers
  `INTERNAL_ERROR` and is logged with the request id.

## 9. Library choices and lock-in

| Choice | Why | Cost of leaving |
|---|---|---|
| Hono | Runs unchanged on Workers and Node; its RPC types the client | Routes and middleware are rewritten; the modules behind them are not |
| Kysely | One query builder over Postgres and SQLite/D1, no ORM state | Storage implementations are rewritten; they are small and behind interfaces |
| Better Auth | Sessions, OIDC, organizations, API keys with a generated schema | Its tables are the user and tenant data; leaving is a data migration |
| zod | Request schemas, environment, settings definitions | Mechanical |
| LogTape | Works on both platforms without Node-only APIs | Mechanical |
| shadcn / Base UI / Tailwind | Components are source in the repository | None beyond the components themselves |

Infrastructure stays replaceable: the core has no platform API, so a third runtime is a new
folder under `runtime/` and, if its database differs, new storage implementations.

## 10. Rejected alternatives

- **One database abstraction that hides the difference.** A transaction helper that is real on
  Postgres and a no-op on D1 makes code that is wrong on D1 look right. Rejected: the dialect
  throws, and each storage states its guarantees per database.
- **Postgres from the Worker (through a pooler or HTTP driver) instead of D1.** It would give one
  database, but a Cloudflare deployment would need a second provider. D1 is the first-class
  target because it needs nothing beyond the Cloudflare account. A project that prefers
  Postgres on Workers adds a runtime variant.
- **Running migrations at startup or in a deploy.** A failed or half-applied migration then
  takes the application down with it, and on Workers there is no startup. Migrations are run by
  a person.
- **Environment variables for the deployment's auth choices.** They invite changing in
  production what must not change casually (who may create organizations, how users are
  admitted). They are constants in one file.
- **A shared secrets table.** See [secrets design](secrets/design.md) §7.
- **A generated API client or an OpenAPI step.** The RPC types come from the source directly;
  a generator adds a build step and a second description of the same routes.
- **ESLint.** typescript-eslint does not support TypeScript 7; Oxlint with type-aware rules is
  used.

## 11. Modules

What exists, and nothing else.

| Part | Where | What it is | Docs / contract |
|---|---|---|---|
| App | `src/app.ts` | `createApp(deps)`: mounts the middleware and routes; exports `AppType` | this document |
| HTTP | `src/http/` | Errors, validation, `requireAuth`, `requireAdmin`, request id and request log | `observability/logging`, `tenancy/owner` |
| Config | `src/config/env.ts` | `parseEnv` | this document §6 |
| Auth | `src/auth/` | Better Auth options, the deployment's choices, the log bridge | this document §5 |
| Tenancy | `src/tenancy/` | `Owner`, the membership store, admission strategies | [tenancy](tenancy/design.md); `tenancy/owner`, `tenancy/membership` |
| Secrets | `src/secrets/` | The cipher of stored secrets | [secrets](secrets/design.md); `secrets/cipher` |
| Settings | `src/modules/settings/`, `src/settings-registry.ts` | Declared settings, resolution, patching; no namespace registered | [settings](settings/design.md); `settings/store`, `settings/http-api`, `settings/console` |
| Messages | `src/modules/messages/storable.ts` | Replaces characters a database text column cannot hold (U+0000, unpaired surrogates) in values written from outside sources | code comments |
| Routes | `src/routes/` | `GET /api/health`, `GET /api/me`, `GET`/`PATCH /api/settings`, `POST /api/admin/secrets/reencrypt`; Better Auth under `/api/auth/*` | the specs above |
| Infra | `src/infra/` | `postgres/` (pool, settings), `d1/` (dialect), `sqlite/` (settings) | this document §4 |
| Runtimes | `src/runtime/` | `cloudflare/` and `node/` | this document §3 |
| Frontend | `frontend/src/` | Shell, landing, home, profile, settings page, auth | this document §7 |

Logging (`observability`) is not a folder: it is LogTape used by every part, configured by each
runtime, with its contract in `openspec/specs/observability/logging`.

## 12. Capabilities and features

### 12.1 One direction of dependency

```text
features a project adds      (routes, pages; may use any module)
        │
modules                      (capabilities: settings, …; each imports only the modules it is built on)
        │
core folders                 (http, config, auth, tenancy, secrets)
```

- A **capability module** (`modules/<name>`) knows no feature. It exposes an interface, declares
  the storage interface it needs, and is the only writer of its tables.
- Nothing below a feature imports it. `app.ts`, the two runtime files, `settings-registry.ts`,
  the test dependencies, the frontend's `nav.ts`, `router.tsx` and `settings-sections.ts`, and a
  module's override in `.oxlintrc.json` are the **composition points**: the only places that name every feature, one line each.
- A feature is therefore removed by deleting its files and its lines
  ([removing-a-feature.md](removing-a-feature.md)).

### 12.2 An interface needs a second implementation

An interface is declared where two implementations exist or are certain: a storage has Postgres
and SQLite (and an in-memory one for tests); a runtime has Cloudflare and Node. A single
implementation behind an interface "for later" is an invented layer
([philosophy](philosophy.md) clause 2).
