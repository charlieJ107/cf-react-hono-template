# Philosophy — cf-react-hono-template

> Durable layer. Edited in place, only with the approval of whoever is responsible for
> the project (`coding.md` §3.1).
> Modules inherit all clauses and record only local specialisations.

---

## 1. The simplest design that works wins

**Statement:** Reason from first principles about what a feature actually needs, and
choose the simplest design that satisfies it. Every layer, abstraction, and moving
part must justify itself by a concrete need we have today.

**Why:** Layered wrappers and abstractions look decoupled but depend on each other in
practice. They make debugging harder without solving the problems they were built
for. A template is copied many times, so every unnecessary part is multiplied.

**Applies, e.g.:** Environment variables are parsed once into one typed object, and code
reads its fields; no module wraps them in a config type of its own. A setting is a typed
member with a default in code, not a row in a schema table.

**Yields when:** A simpler design would lose data the project has decided to keep
(clause 4), or would break the deployment model (clause 5).

---

## 2. Model the real thing; no invented layers

**Statement:** Concepts in the code correspond to things that exist (a user, an
organization, a request, a database with the guarantees it really gives). We do not introduce
intermediate concepts whose only purpose is to make different things look alike.

**Why:** A layer that hides a real difference hides the facts a developer needs when something
goes wrong, and code written against the pretended sameness is wrong on one side.

**Applies, e.g.:** Postgres and D1 are two databases with different guarantees. Each storage has
an implementation per database, and the D1 dialect refuses to begin a transaction instead of
silently doing nothing, so no code believes it has atomicity it does not have. A tenant is a
better-auth organization, not a tenant table of our own beside it.

**Yields when:** Never as a principle. An interface with two real implementations (a storage
port, a runtime) is not an invented layer; it is how the core stays platform-neutral.

---

## 3. Use the ecosystem fully instead of wrapping it

**Statement:** When a well-maintained library already defines the contract for a
problem, we adopt it directly. We do not wrap it in our own neutral layer out of
fear of lock-in. Configuration that a tool's CLI generates is generated, then adjusted.

**Why:** A wrapper uses a small part of the library, has to be maintained, and loses what the
library does well. The wrapping costs more than any migration it is meant to prevent.

**Applies, e.g.:** Hono's RPC client types the web client from the backend's routes; there is no
request layer on top of it. Better Auth's session hook and plugins are used as they are, and its
`auth generate` produces the schema. UI components come from the shadcn CLI and are not edited
by hand.

**Yields when:** Anti-lock-in (`coding.md` §1.2) still governs **infrastructure**: the database,
hosting and identity stay replaceable, which is why the core uses Web-standard APIs only and
each platform is confined to its runtime folder. When we accept a library as a contract,
`design.md` records why and what an exit would cost.

---

## 4. Keep the data

**Statement:** Data the system has accepted is kept. Deletion, garbage collection, and
irreversible compaction are not features unless a project explicitly asks for one.

**Why:** The record is worth more than the storage it takes, and a deletion that turns out to
be wrong cannot be undone.

**Applies, e.g.:** The tables the template adds carry `deleted_at`; removing something in a product is a soft delete.
Organizations cannot be deleted, and owned rows reference them with `on delete restrict`.

**Yields when:** A project's explicit product, legal, or privacy requirement mandates
deletion. That amends this clause for that project.

---

## 5. Stateless backend, durable state in the database

**Statement:** Backend processes hold no durable state. Everything needed to continue
work after a restart lives in the database (Postgres on Node, D1 on Cloudflare). On Cloudflare
this is not a choice: an isolate can disappear between two requests.

**Why:** Processes and isolates can be restarted or replaced at any time without losing
committed work, and the architecture stays easy to reason about when all state is in
one place.

**Applies, e.g.:** Settings are read from the database on each request; nothing is cached in a
process. The Worker assembles the application once per isolate from its bindings and keeps
nothing else.

**Yields when:** A capability genuinely needs stateful infrastructure beyond the database
(object storage, a queue). That case is recorded in `design.md` with an implementation for each
target the project keeps. It is never introduced silently.
