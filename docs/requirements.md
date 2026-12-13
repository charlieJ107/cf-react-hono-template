# Requirements — cf-react-hono-template

> Durable layer. Business and product intent only; architecture is in `design.md`.

---

## What it is

This template is a **full-stack application that projects start from**. A project copies it,
replaces the placeholders, and adds its own product on top. It has a web client, an API, sign-in,
and the storage and conventions that a product would otherwise build first. It has no product
features of its own.

It deploys to two targets from one codebase:

- **Cloudflare Workers with D1**, the first-class target: one Worker serves the API and the web
  client, the database is D1.
- **Node with Docker and Postgres**: one container serves the API and the web client.

A project may keep both or delete one.

## Why it exists

Every web product needs the same groundwork before its distinctive part can be built, and
that groundwork is where products accumulate accidental decisions:

- **Sign-in and identity** are wired by hand, differently each time, and the first administrator
  is created by editing a database.
- **Ownership of data** is decided late. Adding tenants to tables that were keyed by user alone
  is a migration of everything.
- **Configuration, errors and logs** grow per feature, so each feature reads the environment,
  reports errors and logs in its own way.
- **Platform lock-in** creeps in: code written for one host uses its APIs everywhere, and
  moving to another host is a rewrite.

The template settles these once, in a small amount of explicit code, so a project starts at its
first feature.

## For whom

- **A developer or a small team starting a product**, who want a working, deployable
  application on the first day and conventions that an AI coding agent can follow.
- **The users of that product**, who sign in, see their own data, and never see another
  user's or another tenant's.
- **Whoever operates a deployment**, who runs migrations by hand, sets a few variables, and
  reads logs.

## Capabilities

### Two deployment targets, one codebase

The same routes, the same behaviour and the same contracts on both targets. Platform-specific
code is confined to a small, named part of the backend. Where a platform cannot give a
guarantee the other gives (D1 has no interactive transactions), the difference is stated, not
hidden.

### Sign-in

Users sign in through an external OIDC provider (`auth.zhuoling.space` as shipped; a project
points it at its own). An application without an identity provider can switch on email and
password sign-in instead. A deployment gets its first administrator from one variable. API keys
and bearer tokens authenticate non-browser clients.

### Tenancy

Data belongs to a user within a tenant. A tenant is the user's personal space, which every user
has and which is not an organization, or an organization that users create and share. As
shipped, users start in their personal space and may create organizations; a deployment can
instead put every user into one default organization, or require an organization for every
request. What one owner stores is absent for every other owner. See
[tenancy](tenancy/requirements.md).

### Settings

A feature declares the choices a user can make about it, with defaults in code. The user sees
them on one Settings page and changes them one control at a time. Adding a setting needs no
migration. The template declares none. See [settings](settings/requirements.md).

### Stored secrets

Secrets that must later be handed back unchanged to an outside system (an API token a user
entered, for example) are stored encrypted, and can be re-encrypted after the deployment's
secret is rotated. The template has no such secret yet; the cipher is there for the first
feature that needs one. See [secrets](secrets/design.md).

### Diagnostics

Every API request has an id that the client sees and that every log record of the request
carries. Errors reach the client in one stable shape. Logs never contain secrets or request
content.

### A typed contract between client and API

The web client calls the API through types read from the backend's source, so a changed route
fails the client's type-check, not a user's request.

### A working method

The repository carries its working agreement: durable documents, one OpenSpec change per task,
behaviour contracts as specs, and the checks a change must pass. A project keeps using it or
replaces it.

## What success looks like

- A new project deploys to Cloudflare or to a container on its first day, with sign-in working.
- Adding a feature touches the feature's own files and one line per composition point; removing
  it later is deleting those files and lines.
- Nothing in the core imports a platform API, and both targets pass the same contract tests.
- A user of one tenant cannot read or change anything of another, even when a query forgets its
  filter.
- A failure reported by a user can be followed from the response's request id to its log records.

## Scope boundaries

- **No product features**: no content model, no dashboards, no admin console pages.
- **No AI features.**
- **No deployment pipeline**: CI checks the code and that it builds for both targets; a project
  builds its own deployment.
- **No tenant administration**: no organization switcher, member management or invitation pages.
- **No file storage, background jobs, queues or email.** A project adds what it needs, behind
  interfaces of its own, on each target it keeps.
- **No payment or billing.**

## Known constraints

- **Node 24 or newer** for development and for the Node target.
- **Cloudflare D1 is SQLite without interactive transactions.** Code that runs on D1 uses single
  statements or idempotent steps, and a guarantee that needs a transaction is weaker there.
- **Migrations are run by a person**, never by CI, a deploy, the application or the image.
- **Nothing is hard-deleted** by the template's own code; deletion in a product is a soft delete
  unless the project decides otherwise ([philosophy](philosophy.md) clause 4).
- **The salt of stored secrets** is fixed before a project's first deployment and never changed.
