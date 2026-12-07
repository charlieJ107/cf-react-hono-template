# cf-react-hono-template — Documentation

This repository is a full-stack template that projects start from: an npm-workspaces monorepo
with a React SPA (`frontend/`) and a Hono API (`backend/`), Better Auth for sign-in, and one
platform-neutral backend core assembled by two runtimes. It deploys to Cloudflare Workers with D1
(first-class) and to Node + Docker + Postgres. It ships the foundations every application needs
(sign-in, tenancy, settings, a cipher for stored secrets, logging) and no product features.

## How these docs work

This tree follows the spec-driven development agreement in [`coding.md`](coding.md)
(a generic working agreement; never edited per project).
Read it first. The durable layer lives here under `docs/`; the timeline layer (one
change per task, with its proposal, delta specs, design, tasks and notes) is run by
OpenSpec under the repository's `openspec/`. [`workflow.md`](workflow.md) records how
the two fit together.

Standing project conventions for agents — commands, architecture boundaries, the
migration rules, the dev-server etiquette — live in the repository's
[`AGENTS.md`](../AGENTS.md). The repository's front page, with the quick start for both
deployment targets, is the root [`README.md`](../README.md).

Git and GitHub collaboration follows [CONTRIBUTING.md](../CONTRIBUTING.md): commit
and branch naming, Issue forms, Draft PRs, validation, human review, and completion.

## Layout

```text
docs/
  coding.md            # the SDD working agreement (verbatim)
  workflow.md          # how coding.md maps onto OpenSpec in this repository
  README.md            # this index
  goal.md              # north star
  philosophy.md        # project principles (changed only with approval)
  requirements.md      # what the template must give a project
  design.md            # architecture: layers, runtimes, databases, module map, rejected alternatives
  decisions.md         # cross-module decisions, append-only (empty in the template)
  changelog.md         # changes that affect the project (empty in the template)
  removing-a-feature.md  # the two rules that keep a feature removable, and the composition points
  backend/
    runbook.md         # migrations and seeds on D1 and Postgres, Better Auth schema changes
  tenancy/             # tenancy (who owns data): requirements and design
  secrets/             # secrets (the cipher of secrets handed back to outside systems): design
  settings/            # settings module: requirements and design

openspec/              # timeline layer, managed by OpenSpec (see workflow.md)
  config.yaml          # context pointers, per-artifact rules, apply/archive guidance (English)
  config.zh.yaml       # the same in Chinese; replaces config.yaml to write changes in Chinese
  schemas/zhuoling.space.en/  # project schema: spec-driven + notes artifact (English)
  schemas/zhuoling.space.zh/  # the same schema in Chinese
  specs/               # current behaviour contract per module/capability (grows by archive)
  changes/             # one folder per active change, created with a project's first change; archive/ holds finished ones
```

Everything in the module map in `design.md` §11 is implemented. A module's durable docs are in
its folder above; its contract is in `openspec/specs/` (`tenancy`, `secrets`, `settings`, and
`observability` for backend logging, which has only its spec). A module's own `decisions.md` and
`changelog.md` are created by a project with their first entry (`coding.md` §3.8, §3.9).

## Language

Project docs are English by default (`coding.md` §10). Each English project document
has a Simplified Chinese mirror beside it named `*.zh-CN.md`, including the frontend
README and the root contribution guide. Start at
the [Chinese documentation index](README.zh-CN.md). Keep both versions in sync when
editing. English is the source of truth; resolve disagreements as
`coding.md` §10 requires.

`AGENTS.md` is in Chinese and the root `README.md` in English; neither has a mirror.
`CLAUDE.md` only references `AGENTS.md`.

GitHub Issue/PR templates are English collaboration forms, not project-document
mirrors. Their language follows the contribution guide. OpenSpec artifacts under
`openspec/` (specs, changes) are written in one language, English by default, and have
no mirror ([`workflow.md`](workflow.md) §6 and §7).

| Document | English | 简体中文 |
|---|---|---|
| Documentation index | [README.md](README.md) | [README.zh-CN.md](README.zh-CN.md) |
| Contribution guide | [CONTRIBUTING.md](../CONTRIBUTING.md) | [CONTRIBUTING.zh-CN.md](../CONTRIBUTING.zh-CN.md) |
| SDD working agreement | [coding.md](coding.md) | [coding.zh-CN.md](coding.zh-CN.md) |
| Workflow (coding.md on OpenSpec) | [workflow.md](workflow.md) | [workflow.zh-CN.md](workflow.zh-CN.md) |
| Goal | [goal.md](goal.md) | [goal.zh-CN.md](goal.zh-CN.md) |
| Philosophy | [philosophy.md](philosophy.md) | [philosophy.zh-CN.md](philosophy.zh-CN.md) |
| Requirements | [requirements.md](requirements.md) | [requirements.zh-CN.md](requirements.zh-CN.md) |
| Design | [design.md](design.md) | [design.zh-CN.md](design.zh-CN.md) |
| Changelog | [changelog.md](changelog.md) | [changelog.zh-CN.md](changelog.zh-CN.md) |
| Decisions (cross-module) | [decisions.md](decisions.md) | [decisions.zh-CN.md](decisions.zh-CN.md) |
| Removing a feature | [removing-a-feature.md](removing-a-feature.md) | [removing-a-feature.zh-CN.md](removing-a-feature.zh-CN.md) |
| Backend runbook | [backend/runbook.md](backend/runbook.md) | [backend/runbook.zh-CN.md](backend/runbook.zh-CN.md) |
| Tenancy requirements | [tenancy/requirements.md](tenancy/requirements.md) | [tenancy/requirements.zh-CN.md](tenancy/requirements.zh-CN.md) |
| Tenancy design | [tenancy/design.md](tenancy/design.md) | [tenancy/design.zh-CN.md](tenancy/design.zh-CN.md) |
| Secrets design | [secrets/design.md](secrets/design.md) | [secrets/design.zh-CN.md](secrets/design.zh-CN.md) |
| Settings requirements | [settings/requirements.md](settings/requirements.md) | [settings/requirements.zh-CN.md](settings/requirements.zh-CN.md) |
| Settings design | [settings/design.md](settings/design.md) | [settings/design.zh-CN.md](settings/design.zh-CN.md) |
