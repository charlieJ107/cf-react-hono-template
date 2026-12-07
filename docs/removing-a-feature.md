# Removing a feature

The template ships nothing optional: what is in it is the base every project keeps (sign-in,
tenancy, secrets, settings, the HTTP layer, the app shell and its pages). This document is the
convention for the features **a project adds**, so that any of them can later be taken out by
deletion. It has two rules and a list of composition points.

## The two rules

1. **Direction.** Nothing below a feature imports it. Under `backend/src/modules` this is checked by
   `npm run lint`: each module has an allow-list of the sibling modules it is built on
   (`.oxlintrc.json`); a module without a list of its own falls under the general `modules/**`
   rule, and no module imports `app.ts`, `routes/` or `settings-registry.ts`. The composition
   points name every feature; that is their job.
2. **No new logic.** Removing a feature is deleting its files and then deleting the lines that
   depend on them. A removal writes no new logic: if it needs a rewritten expression, a new default,
   a moved import or a changed branch, the tree is wrong: change the tree so that the next removal
   is a deletion, and keep the change. After the deletions only the formatting of what remains may
   change: re-indenting it, joining an emptied array or call onto one line, removing a trailing
   comma, and retitling a test whose title no longer matches. Code is written in its ordinary form,
   not reshaped so that a removal touches fewer lines.

## The composition points

Shared files name each feature on lines of its own (a feature may have several of each). Keep
them so when adding a feature.

| File | A feature's lines |
|---|---|
| `backend/src/app.ts` | its imports, its `AppDeps` members, its `.route(...)` lines, its `export type` lines |
| `backend/src/runtime/cloudflare/entry.ts` and `backend/src/runtime/node/api.ts` | one contiguous block that builds it, and one `createApp` member per line |
| `backend/src/settings-registry.ts` | one entry per line (its settings namespace) |
| `backend/test/app-deps.ts` | one member per line |
| `frontend/src/app/nav.ts` | one entry per line, and its icon's import on a line of its own |
| `frontend/src/app/router.tsx` | one route per line |
| `frontend/src/app/settings-sections.ts` | one entry per line (its section of the Settings page) |
| `.oxlintrc.json` | the override with its module's allow-list |

A feature's storage follows the same idea: its tables are in a migration of their own, in both
migration sets (`backend/db/migrations/` and `backend/db/d1/`), and a column it adds to a table
below it is in a migration of its own too.

## How to remove one

1. Delete the feature's files (its module, routes, storage implementations, tests, pages).
2. Delete its lines in the composition points above. The compiler and the linter do not report
   everything: they miss string paths (a nav entry's `to`), a wrapper left empty (a layout route
   with no children left) and doc comments that name the feature.
3. Run `npm run build`, `npm run build:node` and `npm run lint` and delete each line they still
   report. One deletion often exposes the next (an import left unused, a variable that fed only
   the deleted line), so this takes several passes.
4. Delete the feature's rows from shared tests, retitle a test whose title names the feature but
   still tests something that stays, and run `npm test`.
5. `git diff` holds deletions and only the formatting rule 2 allows; no new logic.
6. Decide what to do with what stays behind. Drop npm packages with
   `npm uninstall -w <workspace> <package>`. The feature's migrations and tables stay in both
   timelines: a migration that has run anywhere that is not disposable is frozen
   ([`AGENTS.md`](../AGENTS.md)); a project that has never deployed may delete them.

## Removing a deployment target

A project that uses only one target deletes the other the same way; the paths are listed at the
top of [`AGENTS.md`](../AGENTS.md). The core does not change: it imports neither runtime.
