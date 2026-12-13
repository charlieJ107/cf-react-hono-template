<!--
Write in English. Follow CONTRIBUTING.md.
Code/executable configuration: link an issue and open a Draft PR before implementation.
Documentation-only changes may use the lightweight path without a dedicated issue or PR.
Base work on master and target master.
Branch: <type>/<issue-number>-<slug>, or docs/<slug> without an issue.
PR title prefixes: [Feat], [Fix], [Hotfix], [Docs], [Refactor], [Perf], [Test], [CI], [Build], [Chore].
Commit prefixes are lowercase: [feat], [fix], [docs], etc. Templates do not enforce titles.
Keep private user data and credentials out of this PR. Replace prompts with actual information.
-->

## Problem and scope

- Problem and resulting behavior:
- Related issue (`Refs #...`, or `Closes #...` only if fully resolved; explain a docs-only exception):
- Scope and exclusions:
- Verifiable acceptance criteria:
- Related SDD spec / plan / notes and other documents:

## Implementation plan

<!-- Fill before implementation; keep the final plan consistent with the SDD contract. -->

- Steps and affected modules/files:
- Key decisions, alternatives, and dependencies:
- Validation plan:
- Current progress, remaining work, and blockers:

## Final changes and operational impact

- Final behavior and material changes to the plan:
- API, authentication, stored data, and compatibility impact (or none):
- Migrations, configuration, and recovery considerations (or not applicable):
- Deployment / production validation needs (or not applicable):

<!-- Production migrations are run manually by a person. CI and Docker builds do not
run migrations or deploy. There is no established deployment or branch-preview pipeline. -->

## Validation evidence

- Full head SHA validated:
- `npm run lint` result, including every error and warning:
- `npm run check` result (Cloudflare build and dry-run deploy):
- `npm run build:node` result:
- `npm test` result:
- `npx openspec validate --all --strict --no-interactive` result:
- Docker build result (required in CI; local result for Docker/packaging changes):
- Documentation/link/language checks and focused behavior tests:
- CI result and link for the current head SHA:
- Browser/API evidence, or why runtime validation is not applicable; coverage limits:

## Ready for review

- [ ] The base branch, title, related issue (or docs-only exception), scope, and plan are correct.
- [ ] Applicable work and local checks are complete; unfinished work remains Draft.
- [ ] CI passes for the current head SHA and the evidence above matches it.
- [ ] English and Chinese documents are synchronized; approved specs are not presented as implemented features.
- [ ] Completed SDD episodes are archived with links repaired; active work remains active.
- [ ] Appropriate existing labels and actual assignees/reviewers are set where applicable.

## Merge review

<!-- Code/executable configuration requires human approval of the current head SHA.
CI, agent review, Ready status, and document approval do not substitute for it.
New commits or conflict resolution require renewed checks and human approval.
If GitHub disallows self-approval, the human maintainer can comment:
"I have reviewed and approve merging <full SHA>." An agent cannot supply that approval.
For documentation-only work, note the lightweight path when applicable. -->

- Human review record and approved SHA, or documentation-only path:
- Unresolved review comments:

## Completion

- Merge result and commit:
- Deployment / production acceptance result, remaining work, or not applicable:
- Issue resolution and cleanup:

<!-- Merge, deployment, and production acceptance are separate outcomes.
After merging, comment on each fully resolved issue in English with the PR link and
result, then close it as completed. If auto-closed, add only a missing resolution comment.
Verify issue state after a merge to a branch other than master; do not assume automatic closure there.
Keep partial fixes and issues requiring outstanding deployment/acceptance open. -->
