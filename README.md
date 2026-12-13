# cf-react-hono-template

A full-stack TypeScript template: a React single-page app and a Hono API in one repository, with
sign-in, tenants, per-user settings, encrypted secrets and structured logging already in place.
The same code deploys to two targets:

- **Cloudflare Workers with D1** (first-class): one Worker serves the API and the built SPA.
- **Node + Docker + Postgres**: one container serves the API and the built SPA.

It contains no product features. A project starts from it (GitHub's "Use this template"), replaces
the placeholders listed at the top of [`AGENTS.md`](AGENTS.md), and adds its own features.

## What is in it

| Area | What you get |
|---|---|
| Frontend (`frontend/`) | React 19, Vite 8, Tailwind CSS 4, shadcn (`base-vega` on Base UI), React Router 8 as a library, SWR over a typed Hono RPC client. An app shell with sidebar and user menu, a landing page, Home, Profile and Settings pages. |
| Backend (`backend/`) | Hono, Kysely, zod, better-auth 1.7, LogTape. A platform-neutral core (`createApp(deps)`) assembled by two runtimes: `src/runtime/cloudflare/` (D1) and `src/runtime/node/` (Postgres). |
| Sign-in | OIDC through better-auth (a preset provider), optional email and password. Admin, organization, API key and bearer plugins. |
| Tenancy | Every owned row belongs to a tenant and a user. A tenant is the user's personal space (every user has one; it is not an organization) or a better-auth organization users create and share. As shipped, users start in their personal space and can create organizations. |
| Settings | A module where a feature declares typed settings with defaults in code; only what a user changed is stored. `GET` / `PATCH /api/settings` and a Settings page. No setting is registered yet. |
| Secrets | A cipher (AES-256-GCM, keys derived per purpose) for secrets that must be handed back to outside systems, with re-encryption after a key rotation. |
| Tooling | TypeScript 7, Oxlint (type-aware), Vitest, OpenSpec for spec-driven changes, a CI workflow, a Dockerfile. |

## Layout

```text
frontend/                 React SPA (Vite); vite.config.cloudflare.ts and vite.config.ts (Node, tests)
backend/
  src/app.ts              createApp(deps): the platform-neutral API
  src/{http,config,auth,tenancy,secrets,modules,routes}/   core: Web-standard APIs only
  src/infra/              drivers and storage: postgres/, d1/, sqlite/
  src/runtime/cloudflare/ Worker entry (D1)          src/runtime/node/  Node server (Postgres)
  db/d1/, db/d1-seeds/    D1 migrations and seed     db/migrations/, db/seeds/  Postgres (kysely-ctl)
  wrangler.jsonc          Worker configuration       .dev.vars.example  Worker variables for development
docs/                     durable documentation (English, with zh-CN mirrors)
openspec/                 behaviour contracts (specs/) and one folder per change
.env.example              variables of the Node runtime and the Postgres CLIs
```

## Requirements

Node 24 or newer (see `.node-version`) and npm. For the Node target, a Postgres database. For
deploying to Cloudflare, a Cloudflare account.

```sh
npm install
```

## Quick start: Cloudflare (Workers + D1)

Local development needs no Cloudflare account: the database is a local D1 kept under
`backend/.wrangler/`.

```sh
cp backend/.dev.vars.example backend/.dev.vars   # then set BETTER_AUTH_SECRET (npx auth secret)
npm run db:migrate:d1:local                      # apply backend/db/d1/*.sql to the local D1
npm run dev                                      # http://localhost:5173, SPA and Worker in one process
```

Deploy:

1. Create the database and put its id into `backend/wrangler.jsonc` (`d1_databases[0].database_id`;
   the shipped value is a placeholder). Rename the Worker and the database there if you like.

   ```sh
   cd backend && npx wrangler d1 create cf-react-hono-template
   ```

2. Add the public address of the deployment to `vars` in `backend/wrangler.jsonc` as
   `BETTER_AUTH_URL` (for example `https://app.example.com`).
3. Apply the migrations and the seed to the remote database, then deploy:

   ```sh
   npm run db:migrate:d1:remote
   npm run db:seed:d1:remote
   npm run deploy            # Cloudflare build, then wrangler deploy
   ```

4. Set the secrets (in `backend/`): `npx wrangler secret put BETTER_AUTH_SECRET`, and
   `ZHUOLING_SPACE_CLIENT_ID`, `ZHUOLING_SPACE_CLIENT_SECRET` and `ADMIN_EMAIL` as needed. The
   Worker answers errors until `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL` are set.

`npm run check` builds and runs `wrangler deploy --dry-run`, which checks the bundle and the
configuration without uploading. Migrations are never run by a deploy.

## Quick start: Node (Docker + Postgres)

```sh
cp .env.example .env      # then set DATABASE_URL and BETTER_AUTH_SECRET (npx auth secret)
npm run db:migrate        # apply backend/db/migrations to the database
npm run dev:node          # API on :3000, Vite on :5173 proxying /api; open http://localhost:5173
```

Production image (serves the API and the built SPA on port 3000; it runs no migrations):

```sh
docker build -t cf-react-hono-template .
docker run --env-file .env -p 3000:3000 cf-react-hono-template
```

`BETTER_AUTH_URL` must be the address the browser uses: `http://localhost:5173` with either dev
server, the public origin in production.

## Sign-in

- **OIDC (preset).** The template is wired to the OIDC provider `auth.zhuoling.space` through
  better-auth's generic OAuth plugin. Set `ZHUOLING_SPACE_CLIENT_ID` and
  `ZHUOLING_SPACE_CLIENT_SECRET`; the redirect URI to register is
  `<BETTER_AUTH_URL>/api/auth/callback/zhuoling.space`. To use another provider, change the
  `genericOAuth` entry in `backend/src/auth/options.ts` and
  `frontend/src/features/auth/auth-client.ts`.
- **Email and password (optional, off as shipped).** Set `emailAndPassword` to `true` in both
  `backend/src/auth/deployment.ts` and `frontend/src/features/auth/deployment.ts`. The landing page
  then shows a sign-in and sign-up form; no schema change is needed. This is the quickest way to
  try the template without an OIDC client. Sign-up does not verify the email address, so with it on
  `ADMIN_EMAIL` promotes only a verified account (see the note in `AGENTS.md`).
- **The first administrator.** Set `ADMIN_EMAIL`; the account with that email gets the `admin` role.
- **Tenants.** Every user has a personal space and acts in it unless the session has an active
  organization; users can create organizations and invite others (there is no organization page
  in the frontend yet). For an application whose users all share one organization, choose
  `joinDefaultTenant` in `backend/src/auth/deployment.ts` and run the default organization's
  seed once per database (`npm run db:seed`, or `npm run db:seed:d1:local` / `:remote`); the other
  choices are values in the same file.

## Commands

| Task | Command |
|---|---|
| Cloudflare dev server / Node dev servers | `npm run dev` / `npm run dev:node` |
| Cloudflare build / Node build | `npm run build` / `npm run build:node` |
| Cloudflare build and dry-run deploy / deploy | `npm run check` / `npm run deploy` |
| Lint / tests | `npm run lint` / `npm test` |
| D1 migrations and seed | `npm run db:migrate:d1:local` (`:remote`), `npm run db:seed:d1:local` (`:remote`) |
| Postgres migrations and seed | `npm run db:migrate`, `npm run db:seed` |
| OpenSpec validation | `npx openspec validate --all --strict --no-interactive` |

## Two databases

Every table exists in both migration sets, and every storage has a Postgres and a SQLite
implementation that pass the same contract tests. D1 has no interactive transactions, so a few
guarantees are deliberately weaker there (for example, a settings patch that spans several
namespaces is atomic on Postgres and not on D1). The differences are listed in
[`docs/design.md`](docs/design.md) and in `AGENTS.md`. A project that needs only one target can
delete the other.

## Documentation

- [`AGENTS.md`](AGENTS.md) (Chinese): the conventions agents and contributors follow, the
  checklist for starting a project from the template, and what is not done yet.
- [`docs/README.md`](docs/README.md): the documentation index. Start with
  [`docs/design.md`](docs/design.md) (architecture) and
  [`docs/backend/runbook.md`](docs/backend/runbook.md) (migrations, seeds, auth schema changes).
- [`docs/coding.md`](docs/coding.md) and [`docs/workflow.md`](docs/workflow.md): the spec-driven
  working agreement and how it runs on OpenSpec here.
- [`CONTRIBUTING.md`](CONTRIBUTING.md): branches, commits, pull requests and required checks.
- [`openspec/specs/`](openspec/specs/): the behaviour contracts of tenancy, secrets, settings and
  logging.

## License

This project is licensed under the Mozilla Public License 2.0. See [LICENSE](LICENSE).
