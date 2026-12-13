# workflow.md — How `coding.md` runs on OpenSpec in this repository

[`coding.md`](coding.md) is the working agreement and is never edited per project. This
page records how its two document families are realised here: the **durable layer**
stays under `docs/`, and the **timeline layer** (episodes) is run by
[OpenSpec](https://github.com/Fission-AI/OpenSpec) under `openspec/`. Where the two
disagree in wording, `coding.md` states the intent and this page states the mechanism.

## 1. What lives where

| coding.md | Here | Lifecycle |
|---|---|---|
| Durable layer: `philosophy`, `requirements`, `design`, `blueprint`, `goal`, module durable docs, `decisions.md`, `changelog.md`, `runbook.md` | `docs/` and `docs/<module>/`, unchanged | Edited in place; zh-CN mirror kept in sync |
| **Current behaviour contract** (coding.md has no home for it after an episode is archived) | `openspec/specs/<module>/<capability>/spec.md`, built up by archive merges | Edited only through a change's delta specs |
| Active episode `spec.md` / `plan.md` / `notes.md` | `openspec/changes/<kind>-<topic>/` with `proposal.md`, `specs/` (deltas), `design.md`, `tasks.md`, `notes.md` | Created by `/opsx:propose`, worked by `/opsx:apply`, retired by `/opsx:archive` |
| `timeline/<timestamp>.<kind>.<topic>/` | `openspec/changes/archive/<YYYY-MM-DD>-<kind>-<topic>/` | Frozen; for humans; not loaded by agents by default |

`<module>` is a row of the module table in [`design.md`](design.md) §11. `<kind>` is
`feature | bugfix | refactor | migration | experiment | hotfix`.

## 2. Artifact mapping

| Former file | OpenSpec artifact | What goes there |
|---|---|---|
| `spec.md` objective, DoD, scope | `proposal.md` | Why, what changes, capabilities touched, impact, definition of done, out of scope, which `goal` it advances, task tier |
| `spec.md` contract | `specs/<module>/<capability>/spec.md` | One `### Requirement:` per observable behaviour (≤ 500 characters of prose), each with `#### Scenario:` WHEN/THEN blocks. The machine-readable contract (TypeScript signatures, zod shapes, error tables) sits in a fenced code block under a `#### Scenario: Shape`. Sections outside requirements are dropped at archive, so nothing binding goes there. |
| `plan.md` decisions and pitfalls | `design.md` | Construction-level choices worth not re-deriving, risks, pitfalls, migration plan |
| `plan.md` steps | `tasks.md` | Dependency-ordered checkboxes, each with its verification; the last group is the closing checks |
| `notes.md` | `notes.md` (added by the project schema `zhuoling.space.en`) | Outcome header plus dated entries; escalations and reconciliations with their why |

The precision standard is unchanged: the delta spec pins the contract (coding.md §4.1)
and leaves the construction to the implementer. `design.md` under `docs/` remains the
shape; `openspec/specs/` is the contract.

## 3. Task tiers → commands

| Tier (coding.md §6) | Here |
|---|---|
| Quick-fix | No change folder. Make the fix, one line in the changelog. |
| Feature | `/opsx:propose` → review → `/opsx:apply` → `/opsx:archive`. `design.md` only when OpenSpec's own criteria apply (cross-cutting, new dependency, risk). |
| Module | As Feature, plus write or update `docs/<module>/requirements.md` and `design.md` before or alongside the proposal. |
| Greenfield | Durable layer first, with the user; then module by module. |
| Pure refactor / tooling / docs with no behaviour change | A change with `skip_specs: true` in its `.openspec.yaml`, or Quick-fix. |

The workflow loop of coding.md §7 maps as: understand intent → `/opsx:explore`; draft
the contract → `/opsx:propose` (planning only; the user reviews before any code);
build and verify → `/opsx:apply`; reconcile → `/opsx:update` (contract-level
discoveries go through it, escalating per §1.1; interior discoveries do not); archive →
`/opsx:archive`.

## 4. Archive duties

`/opsx:archive` validates the change, merges the deltas into `openspec/specs/` and moves
the folder to `openspec/changes/archive/`. Before running it (these are also the archive
guidance in `openspec/config.yaml`):

- the proposal's definition of done is met; an approved spec is not an implemented feature;
- `notes.md` has its outcome header (`completed | abandoned | superseded`) and a summary;
- the module changelog is updated, bubbling to the parent when an external interface or
  behaviour changed (coding.md §3.9);
- cross-episode decisions are in the module's `decisions.md` (coding.md §3.8);
- durable docs changed in the episode have their zh-CN mirrors in sync.

## 5. Checks

`npx openspec validate --all --strict --no-interactive` must pass alongside
`npm run lint`, `npm run check`, `npm run build:node` and `npm test`; CI runs all five. `openspec status
--change <name>` shows which artifacts exist. Archived changes are checked for fully
ticked tasks.

## 6. Setup and upgrades

- The CLI is a pinned root devDependency (`@fission-ai/openspec`). After bumping it, run
  `npx openspec update` and commit the regenerated `.claude/commands/opsx/` and
  `.claude/skills/openspec-*/`. Those files are generated; do not hand-edit them.
- Project configuration is `openspec/config.yaml` (context pointers, per-artifact rules,
  apply and archive guidance) and the project schema `openspec/schemas/zhuoling.space.en/`
  (forked from `spec-driven`, plus the `notes` artifact). Validate the schema with
  `npx openspec schema validate zhuoling.space.en`.
- The template ships two project schemas: `openspec/schemas/zhuoling.space.en/` (English,
  selected by `openspec/config.yaml`) and `openspec/schemas/zhuoling.space.zh/` (Chinese).
  To write changes in Chinese, replace `openspec/config.yaml` with the content of
  `openspec/config.zh.yaml`. A project picks one when it starts.
- Telemetry is disabled per machine with `npx openspec config set telemetry.enabled
  false`; CI sets `OPENSPEC_TELEMETRY=0`.

## 7. Language

OpenSpec artifacts (`openspec/**`) are written in one language and have no mirror.
English is the default; Chinese is the alternative a project selects as §6 describes,
keeping OpenSpec's parser keywords and code identifiers in English. The
durable docs under `docs/` keep their `*.zh-CN.md` mirrors per coding.md §10.
