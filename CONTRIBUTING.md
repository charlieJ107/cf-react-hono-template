# Contributing

[简体中文](CONTRIBUTING.zh-CN.md)

This project is a self-hosted AI platform built from a reusable full-stack
template. Contributions include bug reports, feature requests, documentation, and
code. Reporting a problem does not require development experience.

Read [AGENTS.md](AGENTS.md) for repository conventions and the
[documentation index](docs/README.md) for the approved requirements and architecture.
The [SDD agreement](docs/coding.md) governs contracts, task documents, and archives.
This guide governs Git and GitHub collaboration.

## Report a problem or request an improvement

Search existing issues, then use the repository's issue forms (Issues → New issue):

- **[Bug]**: what went wrong, how to reproduce it, and what you expected.
- **[Feature Request]**: your use case and the outcome you need.
- **[Task]**: documentation improvements or other maintenance requests.

Reporters do not need to propose an implementation or write acceptance criteria.
Issues hold the problem, clarifications, related links, and the eventual resolution.
Implementation plans, development progress, blockers, CI evidence, and review or
release status belong in PRs.

Use English for commit messages and GitHub titles, descriptions, comments, reviews,
and templates. Project documents are English with Simplified Chinese mirrors; update
both together. The reusable GitHub templates themselves are English, so they have no
second active Chinese template.

Keep secrets, cookies, tokens, private conversations, and real user data out of
reports, fixtures, and screenshots. Report suspected vulnerabilities through a
private channel confirmed with the maintainer; do not assume private vulnerability
reporting is enabled.

## Branches and commit messages

The default branch is `master`. Base work on the latest `origin/master` and target `master`
for PRs. Coordinate with the maintainer before opening a PR against another base.

Use a short-lived branch named `<type>/<issue-number>-<short-description>`, with
lowercase, hyphen-separated words. Use the real issue number, for example
`fix/123-model-filter`. A documentation branch without an issue may use
`docs/<short-description>`. Preserve existing branches and unrelated working changes;
do not rename another task's branch or use `git stash` to clear its work.

| Main purpose | Branch prefix | Commit prefix | PR title prefix |
|---|---|---|---|
| Feature | `feat/` | `[feat]` | `[Feat]` |
| Bug fix | `fix/` | `[fix]` | `[Fix]` |
| Urgent production fix | `hotfix/` | `[hotfix]` | `[Hotfix]` |
| Documentation | `docs/` | `[docs]` | `[Docs]` |
| Refactoring | `refactor/` | `[refactor]` | `[Refactor]` |
| Performance | `perf/` | `[perf]` | `[Perf]` |
| Tests | `test/` | `[test]` | `[Test]` |
| CI / automation | `ci/` | `[ci]` | `[CI]` |
| Build tooling / dependencies | `build/` | `[build]` | `[Build]` |
| Other maintenance | `chore/` | `[chore]` | `[Chore]` |

Commit subjects use `[type] Imperative summary`, for example
`[docs] Approve settings documentation`. Keep each commit focused and reviewable; add a
body when the reason, compatibility impact, or verification needs explanation. Do not
split a coherent fix just because it also changes tests or docs. A squash commit uses
the lowercase commit prefix even though the PR title uses the title-case prefix.

Issues are classified by the problem, commits and PRs by their main change. Several
PRs of different types may address the same issue. Templates suggest titles; they do
not enforce them. Agents commit or push only when the user requests it; permission
to commit is not permission to push, merge, or deploy.

## Choose the workflow

**Documentation only.** Explanatory text, guides, translations, and non-executable
Issue/PR templates may be edited and committed directly by a maintainer without a
dedicated issue or PR. Check accuracy, links, and language parity. Use a PR when
discussion or review helps. Contributors without write access still submit through
a PR or a maintainer.

**Code or executable configuration.** Application code, dependencies, migrations,
workflows, and deployment configuration follow the full workflow, even if docs change
with them:

1. Create or reuse an issue describing the problem. Avoid duplicate issues.
2. Create a branch from the correct, current integration base. Preserve unrelated work.
3. Push an initial meaningful change and open a Draft PR using the
   [PR template](.github/pull_request_template.md). Record scope, acceptance criteria,
   implementation plan, and validation before implementation. Link the active OpenSpec
   change (`openspec/changes/<name>/`, see [`docs/workflow.md`](docs/workflow.md)) where
   required; keep the contract there and summarize it in the PR.
4. Implement and verify locally. Update the PR as scope, decisions, or blockers change.
5. Push the completed changes, check CI for the current head SHA, and supply applicable
   runtime evidence or explain its limits. Mark Ready for review only when the work is
   ready for a human maintainer.
6. Obtain human approval of the current head SHA before merging. Code and executable
   configuration enter the integration branch through a PR, including hotfixes.

For agents, the workflow describes what must happen; it does not grant blanket
authorization to publish issues, comments, or PRs, push commits, merge, or deploy.
Follow the user's authorization for those actions. Local preparation can continue
while an external action awaits authorization.

## Local setup and validation

Use the Node version in [.node-version](.node-version) (Node 24 or newer) and npm.
Install from the lockfile with `npm ci`. For the Cloudflare dev server (`npm run dev`), create
the ignored `backend/.dev.vars` from [backend/.dev.vars.example](backend/.dev.vars.example);
for the Node dev servers (`npm run dev:node`) and the Postgres CLIs, create the ignored root
`.env` from [.env.example](.env.example). Supply development values only.

Database setup and migrations follow the [backend runbook](docs/backend/runbook.md).
On Cloudflare the development database is the local D1 that `wrangler` keeps under
`backend/.wrangler/`; on Node it is whatever `DATABASE_URL` in the root `.env` points at, and
each contributor uses their own development Postgres. Never point routine checks at production.
Tests use fake dependencies or an in-memory SQLite database holding the D1 schema, never a real
database.

Before starting `npm run dev` (port 5173) or `npm run dev:node` (ports 3000 and 5173), check
those ports. Reuse an appropriate server
only with its owner's agreement; do not kill someone else's process or change ports.
An agent must stop its own servers after the task and verify that the ports are free.

Every completed change runs the repository's required checks:

```sh
npm run lint
npm run check
npm run build:node
npm test
npx openspec validate --all --strict --no-interactive
```

`npm run check` is the Cloudflare check: the Cloudflare build (`npm run build`) followed by
`wrangler deploy --dry-run`, which bundles the Worker and checks its configuration without
uploading. `npm run build:node` is the Node build.

Report all lint errors and warnings. Add meaningful regression tests for behavior
changes, not placeholder tests for documentation. Review links, examples, approval
states, and English/Chinese consistency for documentation changes.

[CI](.github/workflows/ci.yml) runs those checks and builds the Docker image for every
PR and pushes to `master`. For Docker or packaging changes, also validate
locally with `docker build -t cf-react-hono-template .`. CI does not run migrations or deploy.
Record the tested commit, commands, results, and coverage limits in the PR.

There is no established deployment or branch-preview pipeline. Do not claim a
preview exists or that a merge deploys the application. Record local/browser/API
validation appropriate to the change and describe any remaining production checks.

## Contracts, data, and documentation

- Follow the core/runtime boundary and API error/RPC conventions in AGENTS.md.
- Explain changes to stored data, tenancy, auth, settings, or public API behavior.
- Never edit an applied migration. Add a new migration and describe its compatibility
  and recovery implications. Production migrations are run manually by a person.
- Update `.env.example` and `backend/.dev.vars.example` with placeholders when adding
  configuration; never commit keys.
- Keep durable documents current, and retain the OpenSpec change (proposal, delta
  specs, design, tasks, notes) for substantive tasks. PRs link these documents rather
  than maintaining a second contract. Archive completed changes with `/opsx:archive`
  (`openspec/changes/archive/`), which merges the deltas into `openspec/specs/`. An
  approved spec is not an implemented feature; do not archive unfinished work.
- Preserve historical dates and decisions. Follow `docs/coding.md` for approval and
  language conflicts rather than silently rewriting either language.

## Labels, review, and completion

Reuse existing English labels such as `bug`, `enhancement`, and `documentation`.
Bug and Feature forms prefill the first two; maintainers classify general requests
after triage. Add labels only for a recurring need, and only when they actually exist.
Use assignees, reviewers, milestones, and Projects when there is a real coordination
need. Use GitHub's Draft/Ready, review, and check states instead of duplicate status
labels or copying PR progress into issues.

Before merging code or executable configuration, checks must pass for the current
head SHA, review comments must be resolved, and a human maintainer must approve that
SHA. New commits or conflict resolution require renewed checks and approval. CI,
agent review, Ready status, and document approval do not substitute for that review.
If GitHub does not allow the sole maintainer to approve their own PR, the human may
record `I have reviewed and approve merging <full SHA>.` in a PR comment. An agent
does not write that approval on the maintainer's behalf. Squash merge is the default.

Use `Refs #number` while any issue scope remains unresolved. Use `Closes #number`
only when the PR fully resolves it and closure on merge is appropriate. For PRs into
a branch other than `master`, verify issue state after merging rather than assuming
automatic closure on a non-default branch.

After merging, add an English resolution comment linking the PR and summarizing the
outcome, then close each fully resolved issue as completed. If already auto-closed,
add only a missing resolution comment. Partial fixes stay open. If deployment or
downstream acceptance is part of the issue's scope, keep it open until that work is
done. Otherwise issue closure means the codebase is fixed; merge, deployment, and
production acceptance are separate outcomes recorded in the PR.

Templates become repository defaults after reaching the default branch. They are
guidance, not branch protection or CI enforcement. This guide does not claim that
remote rulesets, deployment automation, or new labels have been configured.
